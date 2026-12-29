/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { Client } from '@modelcontextprotocol/client'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv'
import { After, Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { ALLOWLIST } from '../../../cli/src/mcp/tools/index.js'
import { drainStderr, makeTransport } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { awsConfigPath, awsCredentialsPath, realAwscliEnvironment } from './awscli-environment.js'

const CALL_TIMEOUT_MS = 120_000
// テスト用アカウントの資源の名前（libs/ci/templates/ci-aws-reader/template.yaml）
const RESOURCE_PREFIX = 'pecot-ci-aws-reader-'
const MISSING_NAME = `${RESOURCE_PREFIX}missing`
const MISSING_QUERY_ID = '00000000-0000-4000-8000-000000000000'
// Athena のクエリの終わりを待つ上限と間隔
const QUERY_WAIT_MS = 60_000
const QUERY_POLL_MS = 2000
// テーブルを読まずに、結果を取得するまで完了しない大きさのクエリ
const UNFINISHED_QUERY = 'SELECT count(*) FROM UNNEST(sequence(1, 10000)) AS a(x) CROSS JOIN UNNEST(sequence(1, 10000)) AS b(y) CROSS JOIN UNNEST(sequence(1, 10)) AS c(z)'
// AWS に存在しないアクセスキー
const INVALID_KEYS = 'aws_access_key_id = AKIAINVALIDKEY00000\naws_secret_access_key = invalid\n'
const DEFAULT_REGION = 'ap-northeast-1'
// 期限切れの認証情報を使用する、期限からの上限。関数が毎日発行するので、動作していれば 2 日以内になる
const EXPIRED_LIMIT_MS = 3 * 24 * 60 * 60 * 1000
const QUERY_DONE_STATES = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED'])

interface ToolResult {
  readonly name: string
  readonly isError: boolean
  readonly structured: Readonly<Record<string, unknown>> | undefined
  readonly sentence: string
}

interface McpSession {
  readonly client: Client
  readonly stderr: () => string
}

/**
Scenario だけの AWS の設定ファイル。プロファイルの節を足すたびに書き直す
*/
interface AwsFiles {
  readonly directory: string
  readonly config: Map<string, string>
  readonly credentials: Map<string, string>
}

// Scenario ごとの World に、呼んだ結果・サーバとの接続・AWS の設定ファイルを結びつける
const toolResults = new WeakMap<AssertWorld, ToolResult[]>()
const sessions = new WeakMap<AssertWorld, Promise<McpSession>>()
const awsFiles = new WeakMap<AssertWorld, AwsFiles>()

After(async function (this: AssertWorld) {
  const session = sessions.get(this)
  if (session !== undefined) {
    const { client, stderr } = await session
    await client.close()
    this.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  }
  const files = awsFiles.get(this)
  if (files !== undefined) rmSync(files.directory, { recursive: true, force: true })
})

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredEnvironment(name: string): string {
  // eslint-disable-next-line security/detect-object-injection -- name は、このファイルの決まった環境変数の名前
  const value = process.env[name]
  if (value === undefined || value === '') throw new Error(`環境変数 ${name} がありません。CI の job が置く値です`)
  return value
}

function filesOf(world: AssertWorld): AwsFiles {
  const existing = awsFiles.get(world)
  if (existing !== undefined) return existing
  const directory = path.join(world.runDirectory, 'aws')
  mkdirSync(directory, { recursive: true })
  const files: AwsFiles = { directory, config: new Map(), credentials: new Map() }
  awsFiles.set(world, files)
  return files
}

function serialize(sections: ReadonlyMap<string, string>): string {
  return Array.from(sections, ([header, body]) => `[${header}]\n${body}`).join('\n')
}

/**
AWS の config と credentials に節を足す。値はファイルにだけ書き、添付には節の名前だけを残す
*/
function writeProfile(
  world: AssertWorld,
  sections: { readonly config?: Readonly<Record<string, string>>, readonly credentials?: Readonly<Record<string, string>> },
): void {
  const files = filesOf(world)
  const configSections = Object.entries(sections.config ?? {})
  const credentialSections = Object.entries(sections.credentials ?? {})
  for (const [header, body] of configSections) files.config.set(header, body)
  for (const [header, body] of credentialSections) files.credentials.set(header, body)
  writeFileSync(awsConfigPath(files.directory), serialize(files.config))
  writeFileSync(awsCredentialsPath(files.directory), serialize(files.credentials))
  world.attach(
    `config: ${Array.from(files.config, ([header]) => header).join(', ')}\ncredentials: ${Array.from(files.credentials, ([header]) => header).join(', ')}`,
    { mediaType: 'text/plain', fileName: 'AWS の設定ファイルの節' },
  )
}

function region(): string {
  return requiredEnvironment('AWS_REGION')
}

/**
CI の aws-actions/configure-aws-credentials が環境変数に置いたロールの資格情報を、pecot のプロファイルに写す
*/
function writePecotProfile(world: AssertWorld): void {
  const sessionToken = process.env['AWS_SESSION_TOKEN']
  writeProfile(world, {
    config: { 'profile pecot': `region = ${region()}\n` },
    credentials: {
      pecot: `aws_access_key_id = ${requiredEnvironment('AWS_ACCESS_KEY_ID')}\n`
        + `aws_secret_access_key = ${requiredEnvironment('AWS_SECRET_ACCESS_KEY')}\n`
        + (sessionToken === undefined || sessionToken === '' ? '' : `aws_session_token = ${sessionToken}\n`),
    },
  })
}

/**
npx で起動するサーバと同じ dist/main.js を、Claude Code と同じ stdio でつなぐ。aws_sso_login の状態はサーバのプロセスが持つので、Scenario の中では 1 つの接続を使い続ける
*/
async function sessionOf(world: AssertWorld): Promise<McpSession> {
  const existing = sessions.get(world)
  if (existing !== undefined) return existing
  const created = (async () => {
    const transport = makeTransport(realAwscliEnvironment(filesOf(world).directory))
    const stderr = drainStderr(transport.stderr)
    const client = new Client({ name: 'pecot-ci-aws-reader', version: '0.0.0' })
    await client.connect(transport)
    return { client, stderr }
  })()
  sessions.set(world, created)
  return created
}

async function callTool(world: AssertWorld, name: string, arguments_: Readonly<Record<string, unknown>>): Promise<ToolResult> {
  const { client } = await sessionOf(world)
  const result = await client.callTool({ name, arguments: { ...arguments_ } }, { timeout: CALL_TIMEOUT_MS })
  const structured = isRecord(result.structuredContent) ? result.structuredContent : undefined
  const [first] = Array.isArray(result.content) ? result.content : []
  const sentence = first?.type === 'text' ? first.text : ''
  const toolResult = { name, isError: result.isError === true, structured, sentence }
  toolResults.set(world, [...toolResults.get(world) ?? [], toolResult])
  world.attach(
    JSON.stringify({ arguments: arguments_, result }, undefined, 2),
    { mediaType: 'application/json', fileName: `${name} の結果` },
  )
  return toolResult
}

function resultsOf(world: AssertWorld): readonly ToolResult[] {
  const results = toolResults.get(world) ?? []
  if (results.length === 0) throw new Error('ツールを呼んだ結果がありません')
  return results
}

/**
aws_athena_get_query_execution の結果にある、クエリの状態。
*/
function queryStateOf(result: ToolResult): string | undefined {
  const execution = result.structured?.['QueryExecution']
  const status = isRecord(execution) ? execution['Status'] : undefined
  const state = isRecord(status) ? status['State'] : undefined
  return typeof state === 'string' ? state : undefined
}

function lastResultOf(world: AssertWorld, name?: string): ToolResult {
  const result = resultsOf(world).at(-1)
  if (result === undefined || (name !== undefined && result.name !== name)) {
    throw new Error(`${name ?? 'ツール'} を呼んだ結果がありません: ${JSON.stringify(result)}`)
  }
  return result
}

/**
結果の log が、awscli の json の形式のエラーか。
*/
function isJsonError(log: unknown): boolean {
  return typeof log === 'string' && log.includes('"Code": "')
}

function requestLines(block: string): string[] {
  return block.split('\n').map(line => line.trim()).filter(line => line !== '')
}

function parseRequest(line: string): { tool: string, arguments_: Record<string, unknown> } {
  const parsed: unknown = JSON.parse(line)
  if (!isRecord(parsed) || typeof parsed['name'] !== 'string' || !isRecord(parsed['arguments'])) {
    throw new Error(`入力は {"name": "<ツール>", "arguments": {...}} の形にしてください: ${line}`)
  }
  return { tool: parsed['name'], arguments_: { ...parsed['arguments'] } }
}

/**
呼び出し元のアカウントの ID。aws_sts_get_caller_identity の結果から取る
*/
async function accountOf(world: AssertWorld): Promise<string> {
  const identity = await callTool(world, 'aws_sts_get_caller_identity', { profile: 'pecot' })
  const account = identity.structured?.['Account']
  if (typeof account !== 'string' || identity.isError) {
    throw new Error(`アカウントの ID を読めません: ${JSON.stringify(identity)}`)
  }
  return account
}

/**
入力の置き換え。<アカウント>・<リージョン>・<クエリの ID>・<1 時間前>・<今>・<存在しない名前> を実行時の値にする
*/
export interface Placeholders {
  account?: string
  queryExecutionId?: string
  readonly now: Date
}

export function fill(text: string, values: Readonly<Placeholders>): string {
  const now = values.now
  const replacements: Record<string, string | undefined> = {
    '<アカウント>': values.account,
    '<リージョン>': region(),
    '<クエリの ID>': values.queryExecutionId,
    '<1 時間前>': new Date(now.getTime() - 60 * 60 * 1000).toISOString(),
    '<今>': now.toISOString(),
    '<存在しない名前>': MISSING_NAME,
  }
  let filled = text
  for (const [placeholder, value] of Object.entries(replacements)) {
    if (!filled.includes(placeholder)) continue
    if (value === undefined) throw new Error(`${placeholder} の値がまだありません。入力の並びを確かめてください: ${text}`)
    filled = filled.replaceAll(placeholder, () => value)
  }
  return filled
}

/**
Athena のクエリが終わるまで aws_athena_get_query_execution を呼び、最後の結果を返す。終わる前の結果では aws_athena_get_query_results が失敗する
*/
async function waitForQuery(world: AssertWorld, arguments_: Readonly<Record<string, unknown>>): Promise<ToolResult> {
  const deadline = Date.now() + QUERY_WAIT_MS
  for (;;) {
    const result = await callTool(world, 'aws_athena_get_query_execution', arguments_)
    const state = queryStateOf(result)
    if (result.isError || Date.now() > deadline || (state !== undefined && QUERY_DONE_STATES.has(state))) return result
    await sleep(QUERY_POLL_MS)
  }
}

Given('invalid のプロファイルに、AWS に存在しないアクセスキーとシークレットが直に置かれ、SSO の設定は無い', function (this: AssertWorld) {
  writeProfile(this, {
    config: { 'profile invalid': `region = ${process.env['AWS_REGION'] ?? DEFAULT_REGION}\n` },
    credentials: { invalid: INVALID_KEYS },
  })
})

Given('invalid のプロファイルに、AWS に存在しないアクセスキーとシークレット、リージョン、`cli_error_format = json` が設定されている', function (this: AssertWorld) {
  writeProfile(this, {
    config: { 'profile invalid': `region = ${process.env['AWS_REGION'] ?? DEFAULT_REGION}\ncli_error_format = json\n` },
    credentials: { invalid: INVALID_KEYS },
  })
})

Given('pecot のプロファイルに、テスト用アカウントのテストの資源だけを操作できるロールの資格情報がある', function (this: AssertWorld) {
  writePecotProfile(this)
})

Given('テスト用アカウントに、ロールが読む権限を持たない Lambda の関数がある', function (this: AssertWorld) {
  writePecotProfile(this)
})

Given('テスト用アカウントに、ロールが操作を許された名前の前置きで、存在しない名前がある', function (this: AssertWorld) {
  writePecotProfile(this)
})

Given('テスト用アカウントのロールに、Athena のクエリの実行情報と結果を取得する権限がある', function (this: AssertWorld) {
  writePecotProfile(this)
})

Given('Athena に、ID が `{word}` のクエリが無い', function (this: AssertWorld, id: string) {
  // クエリの ID は Athena が無作為に発行するので、ほとんどの桁が 0 の ID のクエリは無い。準備は要らない
  if (id !== MISSING_QUERY_ID) throw new Error(`存在しないクエリの ID は ${MISSING_QUERY_ID} にしてください: ${id}`)
})

const unfinishedQueryIds = new WeakMap<AssertWorld, string>()

Given('Athena に、完了していないクエリがある', async function (this: AssertWorld) {
  writePecotProfile(this)
  const result = await callTool(this, 'aws_athena_start_query_execution', {
    profile: 'pecot',
    query_string: UNFINISHED_QUERY,
    work_group: `${RESOURCE_PREFIX}workgroup`,
  })
  const id = result.structured?.['QueryExecutionId']
  if (typeof id !== 'string' || result.isError) throw new Error(`クエリを開始できません: ${JSON.stringify(result)}`)
  const execution = await callTool(this, 'aws_athena_get_query_execution', { profile: 'pecot', query_execution_id: id })
  const state = queryStateOf(execution)
  if (state === undefined || QUERY_DONE_STATES.has(state)) throw new Error(`クエリが完了しているか、状態を取得できません: ${JSON.stringify(execution)}`)
  unfinishedQueryIds.set(this, id)
})

Given('sso のプロファイルに、テスト用アカウントの IAM Identity Center の設定がある', function (this: AssertWorld) {
  writeProfile(this, {
    config: {
      'profile sso': 'sso_session = pecot-ci-aws-reader\n'
        + `sso_account_id = ${requiredEnvironment('PECOT_CI_AWS_READER_ACCOUNT_ID')}\n`
        + `sso_role_name = ${requiredEnvironment('PECOT_CI_AWS_READER_SSO_ROLE_NAME')}\n`
        + `region = ${region()}\n`,
      'sso-session pecot-ci-aws-reader': `sso_start_url = ${requiredEnvironment('PECOT_CI_AWS_READER_SSO_START_URL')}\n`
        + `sso_region = ${requiredEnvironment('PECOT_CI_AWS_READER_SSO_REGION')}\n`
        + 'sso_registration_scopes = sso:account:access\n',
    },
  })
})

// 値は、テスト用アカウントの関数が AssumeRole で発行した Credentials（AccessKeyId・SecretAccessKey・SessionToken・Expiration）
Given('expired のプロファイルに、期限の切れた一時の認証情報がある', function (this: AssertWorld) {
  const credentials: unknown = JSON.parse(requiredEnvironment('PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS'))
  const fields = new Map(isRecord(credentials) ? Object.entries(credentials) : [])
  const field = (key: string): string => {
    const value = fields.get(key)
    if (typeof value !== 'string') throw new TypeError(`PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS に ${key} がありません`)
    return value
  }
  const expiration = field('Expiration')
  this.attach(expiration, { mediaType: 'text/plain', fileName: '認証情報の期限' })
  const elapsed = Date.now() - Date.parse(expiration)
  if (!(elapsed > 0 && elapsed <= EXPIRED_LIMIT_MS)) {
    throw new Error(`認証情報の期限（${expiration}）が、過去 3 日以内ではありません。テスト用アカウントの Lambda 関数 ${RESOURCE_PREFIX}expired-credentials が停止していないかを確認してください`)
  }
  writeProfile(this, {
    config: { 'profile expired': `region = ${region()}\n` },
    credentials: {
      expired: `aws_access_key_id = ${field('AccessKeyId')}\n`
        + `aws_secret_access_key = ${field('SecretAccessKey')}\n`
        + `aws_session_token = ${field('SessionToken')}\n`,
    },
  })
})

When('build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ', async function (this: AssertWorld, block: string) {
  const request: unknown = JSON.parse(block)
  if (!isRecord(request) || typeof request['name'] !== 'string' || !isRecord(request['arguments'])) {
    throw new Error(`入力は {"name": "<ツール>", "arguments": {...}} の形にしてください: ${block}`)
  }
  await callTool(this, request['name'], request['arguments'])
})

// 入力の行の順に呼ぶ。入力に profile は書かず、すべて pecot のプロファイルで呼ぶ
When('利用者のエージェントが、MCP のクライアントから build した pecot-tools のサーバの awscli の操作を呼び出すすべてのツールを、次の入力で 1 行ずつ呼ぶ', async function (this: AssertWorld, block: string) {
  const values: Placeholders = { now: new Date() }
  const lines = requestLines(block)
  const listed = lines.map(line => parseRequest(line).tool).toSorted((a, b) => a.localeCompare(b))
  const allowed = ALLOWLIST.map(entry => entry.toolName).toSorted((a, b) => a.localeCompare(b))
  if (JSON.stringify(listed) !== JSON.stringify(allowed)) {
    throw new Error(`入力のツールが、awscli の操作を呼ぶツール（${String(allowed.length)} 個）と一致しません: ${JSON.stringify(listed)}`)
  }
  for (const line of lines) {
    const { tool, arguments_ } = parseRequest(fill(line, values))
    const input = { ...arguments_, profile: 'pecot' }
    const result = tool === 'aws_athena_get_query_execution'
      ? await waitForQuery(this, input)
      : await callTool(this, tool, input)
    const account = result.structured?.['Account']
    if (tool === 'aws_sts_get_caller_identity' && typeof account === 'string') values.account = account
    const queryExecutionId = result.structured?.['QueryExecutionId']
    if (tool === 'aws_athena_start_query_execution' && typeof queryExecutionId === 'string') values.queryExecutionId = queryExecutionId
  }
})

When('利用者のエージェントが、MCP のクライアントから、名前で資源を指定するツールを、存在しない名前の次の入力で 1 行ずつ呼ぶ', async function (this: AssertWorld, block: string) {
  const values: Placeholders = { now: new Date(), account: await accountOf(this) }
  // 結果の判定には、入力のツールの結果だけを使う
  toolResults.set(this, [])
  for (const line of requestLines(block)) {
    const { tool, arguments_ } = parseRequest(fill(line, values))
    await callTool(this, tool, { ...arguments_, profile: 'pecot' })
  }
})

When('利用者のエージェントが、MCP のクライアントから次の入力でツールを 1 行ずつ呼び出す', async function (this: AssertWorld, block: string) {
  for (const line of requestLines(block)) {
    const { tool, arguments_ } = parseRequest(line)
    await callTool(this, tool, arguments_)
  }
})

When('利用者のエージェントが、MCP のクライアントから、Athena に存在しないクエリの ID を指定した次の入力で、ツールを 1 行ずつ呼び出す', async function (this: AssertWorld, block: string) {
  for (const line of requestLines(block)) {
    const { tool, arguments_ } = parseRequest(line)
    await callTool(this, tool, { ...arguments_, profile: 'pecot' })
  }
})

When('利用者のエージェントが、MCP のクライアントから `aws_athena_get_query_results` を、そのクエリの ID で呼び出す', async function (this: AssertWorld, block: string) {
  const queryExecutionId = unfinishedQueryIds.get(this)
  const { tool, arguments_ } = parseRequest(fill(block, { now: new Date(), ...(queryExecutionId !== undefined && { queryExecutionId }) }))
  await callTool(this, tool, { ...arguments_, profile: 'pecot' })
})

Then('`aws_athena_get_query_execution` でクエリの完了を確認してから、結果をもう一度取得するよう案内する', function (this: AssertWorld) {
  const { name, sentence } = lastResultOf(this, 'aws_athena_get_query_results')
  if (!sentence.includes('aws_athena_get_query_execution') || !sentence.includes('get the results')) {
    throw new Error(`${name} がクエリの完了を確認するよう案内していません: ${sentence}`)
  }
})

Then('どのツールの結果も isError が true でなく、structuredContent が tools\\/list のそのツールの outputSchema に合う', async function (this: AssertWorld) {
  const { client } = await sessionOf(this)
  const schemas = new Map<string, Readonly<Record<string, unknown>>>()
  let cursor: string | undefined
  do {
    const page = await client.listTools(cursor === undefined ? undefined : { cursor }, { timeout: CALL_TIMEOUT_MS })
    for (const tool of page.tools) if (tool.outputSchema !== undefined) schemas.set(tool.name, tool.outputSchema)
    cursor = page.nextCursor
  } while (cursor !== undefined)
  const validator = new AjvJsonSchemaValidator()
  const failures = resultsOf(this).map((result) => {
    if (result.isError) return `${result.name}: isError が true です: ${result.sentence}`
    const schema = schemas.get(result.name)
    if (schema === undefined) return `${result.name}: tools/list に outputSchema がありません`
    const checked = validator.getValidator(schema)(result.structured)
    return checked.valid ? undefined : `${result.name}: structuredContent が outputSchema に合いません: ${checked.errorMessage}`
  }).filter(failure => failure !== undefined)
  if (failures.length > 0) throw new Error(failures.join('\n'))
})

Then('どのツールも isError が true になり、結果の kind が resource-not-found になる', function (this: AssertWorld) {
  const failures = resultsOf(this)
    .filter(result => !result.isError || result.structured?.['kind'] !== 'resource-not-found')
    .map(result => `${result.name}: ${JSON.stringify(result)}`)
  if (failures.length > 0) throw new Error(`対象が無いことを示していないツールがあります:\n${failures.join('\n')}`)
})

// 失敗の種類は、結果の kind で示す（interface/authored.yaml）
Then('isError が true になり、結果の kind が {word} になる', function (this: AssertWorld, kind: string) {
  const result = lastResultOf(this)
  if (!result.isError || result.structured?.['kind'] !== kind) {
    throw new Error(`${result.name} の結果が、kind が ${kind} の失敗ではありません: ${JSON.stringify(result)}`)
  }
})

Then('pecot-tools の aws_s3_ls が isError になり、アクセスキーかプロファイルを確かめるよう案内する', function (this: AssertWorld) {
  const result = lastResultOf(this, 'aws_s3_ls')
  if (!result.isError || !result.sentence.includes('access key') || !result.sentence.includes('profile')) {
    throw new Error(`aws_s3_ls がアクセスキーかプロファイルを確かめるよう案内していません: ${JSON.stringify(result)}`)
  }
})

Then('結果の kind が auth-invalid になる', function (this: AssertWorld) {
  const result = lastResultOf(this)
  if (result.structured?.['kind'] !== 'auth-invalid') {
    throw new Error(`結果の kind が auth-invalid ではありません: ${JSON.stringify(result)}`)
  }
})

Then('どのツールの結果も isError が true になり、アクセスキーかプロファイルを確かめるよう案内する', function (this: AssertWorld) {
  const failures = resultsOf(this)
    .filter(({ isError, sentence }) => !isError || !sentence.includes('access key') || !sentence.includes('profile'))
    .map(result => `${result.name}: ${JSON.stringify(result)}`)
  if (failures.length > 0) throw new Error(`アクセスキーかプロファイルを確かめるよう案内していないツールがあります:\n${failures.join('\n')}`)
})

// cli_error_format に対応していない awscli は json で出力しない。その版での誤ったパスを防ぐため、log の形式も確かめる
Then('どのツールの結果も、kind が auth-invalid になる', function (this: AssertWorld) {
  const failures = resultsOf(this)
    .filter(({ structured }) => structured?.['kind'] !== 'auth-invalid' || !isJsonError(structured['log']))
    .map(result => `${result.name}: ${JSON.stringify(result)}`)
  if (failures.length > 0) throw new Error(`json の形式のエラーで、kind が auth-invalid でないツールがあります:\n${failures.join('\n')}`)
})

Then('状態が pending で、承認の URL を返す', function (this: AssertWorld) {
  const result = lastResultOf(this, 'aws_sso_login')
  const url = result.structured?.['verificationUrl']
  if (typeof url !== 'string' || result.isError || result.structured?.['state'] !== 'pending' || !url.startsWith('https://')) {
    throw new Error(`aws_sso_login が承認待ちの状態と承認の URL を返していません: ${JSON.stringify(result)}`)
  }
})

Then('続けて aws_sso_login_status を呼ぶと、状態が pending で返る', async function (this: AssertWorld) {
  const result = await callTool(this, 'aws_sso_login_status', { profile: 'sso' })
  if (result.isError || result.structured?.['state'] !== 'pending') {
    throw new Error(`aws_sso_login_status が承認待ちの状態を返していません: ${JSON.stringify(result)}`)
  }
})
