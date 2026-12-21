/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { Client } from '@modelcontextprotocol/client'
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv'
import { After, Given, Then, When } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { ALLOWLIST } from '../../../../src/domain/allowlist.js'
import { drainStderr, makeTransport } from '../../../_helpers/mcp-stdio.js'

const CALL_TIMEOUT_MS = 120_000
// テスト用アカウントの資源の名前（plugins/pecot-tools/scripts/scenario-aws/template.yaml）
const RESOURCE_PREFIX = 'pecot-scenario-'
const MISSING_NAME = `${RESOURCE_PREFIX}missing`
const DENIED_FUNCTION = 'pecot-denied-function'
// Athena のクエリの終わりを待つ上限と間隔
const QUERY_WAIT_MS = 60_000
const QUERY_POLL_MS = 2000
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

function configPath(files: AwsFiles): string {
  return path.join(files.directory, 'config')
}

function credentialsPath(files: AwsFiles): string {
  return path.join(files.directory, 'credentials')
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
  writeFileSync(configPath(files), serialize(files.config))
  writeFileSync(credentialsPath(files), serialize(files.credentials))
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

// プロキシの内側の環境のため、プロキシの変数と CA を渡す
const PASSED_VARIABLES = new Set(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'AWS_CA_BUNDLE'])

/**
サーバに渡す環境変数。資格情報は Scenario の設定ファイルからだけ読ませ、環境変数の資格情報・既定のプロファイル・インスタンスのメタデータは渡さない
*/
function serverVariables(files: AwsFiles): Record<string, string> {
  const passed = Object.entries(process.env).filter((entry): entry is [string, string] =>
    PASSED_VARIABLES.has(entry[0]) && entry[1] !== undefined)
  return {
    ...Object.fromEntries(passed),
    PATH: process.env['PATH'] ?? '',
    // SSO のトークンのキャッシュ（~/.aws/sso/cache）を、開発者のものと分ける
    HOME: files.directory,
    AWS_CONFIG_FILE: configPath(files),
    AWS_SHARED_CREDENTIALS_FILE: credentialsPath(files),
    AWS_EC2_METADATA_DISABLED: 'true',
  }
}

/**
npx で起動するサーバと同じ dist/main.js を、Claude Code と同じ stdio でつなぐ。aws_sso_login の状態はサーバのプロセスが持つので、Scenario の中では 1 つの接続を使い続ける
*/
async function sessionOf(world: AssertWorld): Promise<McpSession> {
  const existing = sessions.get(world)
  if (existing !== undefined) return existing
  const created = (async () => {
    const transport = makeTransport(serverVariables(filesOf(world)))
    const stderr = drainStderr(transport.stderr)
    const client = new Client({ name: 'pecot-scenario', version: '0.0.0' })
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

function lastResultOf(world: AssertWorld, name?: string): ToolResult {
  const result = resultsOf(world).at(-1)
  if (result === undefined || (name !== undefined && result.name !== name)) {
    throw new Error(`${name ?? 'ツール'} を呼んだ結果がありません: ${JSON.stringify(result)}`)
  }
  return result
}

function parseArguments(text: string, tool: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed)) throw new Error(`${tool} の入力は JSON の object にしてください: ${text}`)
  return { ...parsed }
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
表の入力の置き換え。<アカウント>・<リージョン>・<クエリの ID>・<1 時間前>・<今> を実行時の値にする
*/
interface Placeholders {
  account?: string
  queryExecutionId?: string
  readonly now: Date
}

function fill(text: string, values: Readonly<Placeholders>): string {
  const now = values.now
  const replacements: Record<string, string | undefined> = {
    '<アカウント>': values.account,
    '<リージョン>': region(),
    '<クエリの ID>': values.queryExecutionId,
    '<1 時間前>': new Date(now.getTime() - 60 * 60 * 1000).toISOString(),
    '<今>': now.toISOString(),
  }
  let filled = text
  for (const [placeholder, value] of Object.entries(replacements)) {
    if (!filled.includes(placeholder)) continue
    if (value === undefined) throw new Error(`${placeholder} の値がまだありません。表の並びを確かめてください: ${text}`)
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
    const execution = result.structured?.['QueryExecution']
    const status = isRecord(execution) ? execution['Status'] : undefined
    const state = isRecord(status) ? status['State'] : undefined
    if (result.isError || Date.now() > deadline || (typeof state === 'string' && QUERY_DONE_STATES.has(state))) return result
    await sleep(QUERY_POLL_MS)
  }
}

Given('invalid のプロファイルに、AWS に存在しないアクセスキーとシークレットが直に置かれ、SSO の設定は無い', function (this: AssertWorld) {
  writeProfile(this, {
    config: { 'profile invalid': `region = ${process.env['AWS_REGION'] ?? 'ap-northeast-1'}\n` },
    credentials: { invalid: 'aws_access_key_id = AKIAINVALIDKEY00000\naws_secret_access_key = invalid\n' },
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

Given('sso のプロファイルに、テスト用アカウントの IAM Identity Center の設定がある', function (this: AssertWorld) {
  writeProfile(this, {
    config: {
      'profile sso': 'sso_session = pecot-scenario\n'
        + `sso_account_id = ${requiredEnvironment('PECOT_SCENARIO_AWS_ACCOUNT_ID')}\n`
        + `sso_role_name = ${requiredEnvironment('PECOT_SCENARIO_AWS_SSO_ROLE_NAME')}\n`
        + `region = ${region()}\n`,
      'sso-session pecot-scenario': `sso_start_url = ${requiredEnvironment('PECOT_SCENARIO_AWS_SSO_START_URL')}\n`
        + `sso_region = ${requiredEnvironment('PECOT_SCENARIO_AWS_SSO_REGION')}\n`
        + 'sso_registration_scopes = sso:account:access\n',
    },
  })
})

// 値は aws sts get-session-token の出力の Credentials（AccessKeyId・SecretAccessKey・SessionToken）
Given('expired のプロファイルに、期限の切れた一時の認証情報がある', function (this: AssertWorld) {
  const credentials: unknown = JSON.parse(requiredEnvironment('PECOT_SCENARIO_AWS_EXPIRED_CREDENTIALS'))
  const fields = new Map(isRecord(credentials) ? Object.entries(credentials) : [])
  const field = (key: string): string => {
    const value = fields.get(key)
    if (typeof value !== 'string') throw new TypeError(`PECOT_SCENARIO_AWS_EXPIRED_CREDENTIALS に ${key} がありません`)
    return value
  }
  writeProfile(this, {
    config: { 'profile expired': `region = ${region()}\n` },
    credentials: {
      expired: `aws_access_key_id = ${field('AccessKeyId')}\n`
        + `aws_secret_access_key = ${field('SecretAccessKey')}\n`
        + `aws_session_token = ${field('SessionToken')}\n`,
    },
  })
  const expiration = fields.get('Expiration')
  if (typeof expiration === 'string') this.attach(expiration, { mediaType: 'text/plain', fileName: '認証情報の期限' })
})

When('build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ', async function (this: AssertWorld, block: string) {
  const request: unknown = JSON.parse(block)
  if (!isRecord(request) || typeof request['name'] !== 'string' || !isRecord(request['arguments'])) {
    throw new Error(`入力は {"name": "<ツール>", "arguments": {...}} の形にしてください: ${block}`)
  }
  await callTool(this, request['name'], request['arguments'])
})

// 表の行の順に呼ぶ。入力に profile は書かず、すべて pecot のプロファイルで呼ぶ
When('利用者のエージェントが、MCP のクライアントから build した pecot-tools のサーバの 22 個のツールを、テストの資源を指定して 1 つずつ呼ぶ', async function (this: AssertWorld, table: DataTable) {
  const rows = table.hashes()
  const listed = rows.map(row => row['ツール'] ?? '').toSorted((a, b) => a.localeCompare(b))
  const allowed = ALLOWLIST.map(entry => entry.toolName).toSorted((a, b) => a.localeCompare(b))
  if (JSON.stringify(listed) !== JSON.stringify(allowed)) {
    throw new Error(`表のツールが、awscli の操作を呼ぶツール（${String(allowed.length)} 個）と一致しません: ${JSON.stringify(listed)}`)
  }
  const values: Placeholders = { now: new Date() }
  for (const row of rows) {
    const tool = row['ツール'] ?? ''
    const arguments_ = { ...parseArguments(fill(row['入力'] ?? '{}', values), tool), profile: 'pecot' }
    const result = tool === 'aws_athena_get_query_execution'
      ? await waitForQuery(this, arguments_)
      : await callTool(this, tool, arguments_)
    const account = result.structured?.['Account']
    if (tool === 'aws_sts_get_caller_identity' && typeof account === 'string') values.account = account
    const queryExecutionId = result.structured?.['QueryExecutionId']
    if (tool === 'aws_athena_start_query_execution' && typeof queryExecutionId === 'string') values.queryExecutionId = queryExecutionId
  }
})

When('利用者のエージェントが、MCP のクライアントから aws_lambda_get_function_configuration をその関数の名前で呼ぶ', async function (this: AssertWorld) {
  await callTool(this, 'aws_lambda_get_function_configuration', { profile: 'pecot', function_name: DENIED_FUNCTION })
})

When('利用者のエージェントが、MCP のクライアントから、名前で資源を指定するツールを存在しない名前で 1 つずつ呼ぶ', async function (this: AssertWorld, table: DataTable) {
  const account = await accountOf(this)
  const inputs = new Map<string, Readonly<Record<string, unknown>>>(Object.entries({
    aws_lambda_get_function_configuration: { function_name: MISSING_NAME },
    aws_logs_describe_log_streams: { log_group_name: MISSING_NAME },
    aws_sqs_get_queue_attributes: { queue_url: `https://sqs.${region()}.amazonaws.com/${account}/${MISSING_NAME}` },
    aws_scheduler_get_schedule: { name: MISSING_NAME },
    aws_ecr_describe_images: { repository_name: MISSING_NAME },
    aws_rds_describe_db_instances: { db_instance_identifier: MISSING_NAME },
    // バケットの名前は全アカウントで共通なので、アカウントの ID を付けて他人のバケットと重ならないようにする
    aws_s3_ls: { s3_uri: `s3://${MISSING_NAME}-${account}/` },
  }))
  // 結果の判定には、表のツールの結果だけを使う
  toolResults.set(this, [])
  for (const row of table.hashes()) {
    const tool = row['ツール'] ?? ''
    const input = inputs.get(tool)
    if (input === undefined) throw new Error(`存在しない名前の入力を決めていないツールです: ${tool}`)
    await callTool(this, tool, { ...input, profile: 'pecot' })
  }
})

Then('どのツールの結果も isError が true でなく、structuredContent が tools/list のそのツールの outputSchema に合う', async function (this: AssertWorld) {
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
