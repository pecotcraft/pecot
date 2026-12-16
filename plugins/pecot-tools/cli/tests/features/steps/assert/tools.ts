/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { Client } from '@modelcontextprotocol/client'
import { After, Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { drainStderr, makeTransport } from '../../../_helpers/mcp-stdio.js'

const PROFILE = 'pecot'
const CALL_TIMEOUT_MS = 120_000

interface ToolResult {
  readonly name: string
  readonly isError: boolean
  readonly structured: Readonly<Record<string, unknown>> | undefined
  readonly sentence: string
}

// Scenario ごとの World に、呼んだ結果を結びつける
const toolResults = new WeakMap<AssertWorld, ToolResult>()
// Given が置いた、Scenario だけの AWS の設定ファイル
const awsFiles = new WeakMap<AssertWorld, Record<string, string>>()
const awsDirectories = new WeakMap<AssertWorld, string>()

After(function (this: AssertWorld) {
  const directory = awsDirectories.get(this)
  if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
})

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// aws の CLI・資格情報・設定を読むので、PATH と AWS_ の変数をサーバに渡す。プロキシの内側の環境のため、プロキシの変数も渡す
const PROXY_VARIABLES = new Set(['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'])
function awsEnvironment(): Record<string, string> {
  const passed = Object.entries(process.env).filter((entry): entry is [string, string] =>
    (entry[0].startsWith('AWS_') || PROXY_VARIABLES.has(entry[0])) && entry[1] !== undefined)
  return { ...Object.fromEntries(passed), PATH: process.env['PATH'] ?? '' }
}

function resultOf(world: AssertWorld, name: string): ToolResult {
  const result = toolResults.get(world)
  if (result?.name !== name) throw new Error(`${name} を呼んだ結果がありません: ${JSON.stringify(result)}`)
  return result
}

Given('invalid のプロファイルに、AWS に存在しないアクセスキーとシークレットが直に置かれ、SSO の設定は無い', function (this: AssertWorld) {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecot-cuj-aws-'))
  awsDirectories.set(this, directory)
  const config = path.join(directory, 'config')
  const credentials = path.join(directory, 'credentials')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp で作ったディレクトリの中
  writeFileSync(config, '[profile invalid]\nregion = ap-northeast-1\n')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- mkdtemp で作ったディレクトリの中
  writeFileSync(credentials, '[invalid]\naws_access_key_id = AKIAINVALIDKEY00000\naws_secret_access_key = invalid\n')
  awsFiles.set(this, { AWS_CONFIG_FILE: config, AWS_SHARED_CREDENTIALS_FILE: credentials })
  this.attach(`${config}\n${credentials}`, { mediaType: 'text/plain', fileName: 'AWS の設定ファイル' })
})

Given('pecot のプロファイルに、バケットの一覧だけを読める AWS の資格情報がある', function (this: AssertWorld) {
  const identity = execFileSync('aws', ['sts', 'get-caller-identity', '--profile', PROFILE, '--output', 'json'], { encoding: 'utf8' })
  this.attach(identity, { mediaType: 'application/json', fileName: 'AWS の呼び出し元' })
})

// npx で起動するサーバと同じ dist/main.js を、Claude Code と同じ stdio でつなぐ
When('build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ', async function (this: AssertWorld, block: string) {
  const request: unknown = JSON.parse(block)
  if (!isRecord(request) || typeof request['name'] !== 'string' || !isRecord(request['arguments'])) {
    throw new Error(`入力は {"name": "<ツール>", "arguments": {...}} の形にしてください: ${block}`)
  }
  const name = request['name']
  // 記録の読み込まれたファイルに、サーバの bin の project の build の入力を数える
  this.commands.push('pecot-tools-mcp')
  const transport = makeTransport({ ...awsEnvironment(), ...awsFiles.get(this) })
  const stderr = drainStderr(transport.stderr)
  const client = new Client({ name: 'pecot-cuj', version: '0.0.0' })
  try {
    await client.connect(transport)
    const result = await client.callTool({ name, arguments: { ...request['arguments'] } }, { timeout: CALL_TIMEOUT_MS })
    const structured = isRecord(result.structuredContent) ? result.structuredContent : undefined
    const [first] = Array.isArray(result.content) ? result.content : []
    const sentence = first?.type === 'text' ? first.text : ''
    toolResults.set(this, { name, isError: result.isError === true, structured, sentence })
    this.attach(JSON.stringify(result, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
  }
  finally {
    await client.close()
    this.attach(stderr(), { mediaType: 'text/plain', fileName: 'サーバの stderr' })
  }
})

Then('pecot-tools の aws_s3_ls が isError でなく、バケットの一覧を返す', function (this: AssertWorld) {
  const result = resultOf(this, 'aws_s3_ls')
  const lines = result.structured?.['lines']
  if (result.isError || !Array.isArray(lines) || lines.length === 0) {
    throw new Error(`aws_s3_ls がバケットの一覧を返していません: ${JSON.stringify(result)}`)
  }
})

// 権限が無いことは、結果の kind の permission-denied で示す（interface/authored.yaml）
Then('pecot-tools の aws_lambda_list_functions が isError になり、権限が無いことを示す', function (this: AssertWorld) {
  const result = resultOf(this, 'aws_lambda_list_functions')
  if (!result.isError || result.structured?.['kind'] !== 'permission-denied') {
    throw new Error(`aws_lambda_list_functions が権限の無いことを示していません: ${JSON.stringify(result)}`)
  }
})

Then('pecot-tools の aws_s3_ls が isError になり、アクセスキーかプロファイルを確かめるよう案内する', function (this: AssertWorld) {
  const result = resultOf(this, 'aws_s3_ls')
  if (!result.isError || !result.sentence.includes('access key') || !result.sentence.includes('profile')) {
    throw new Error(`aws_s3_ls がアクセスキーかプロファイルを確かめるよう案内していません: ${JSON.stringify(result)}`)
  }
})

Then('結果の kind が auth-invalid になる', function (this: AssertWorld) {
  const result = toolResults.get(this)
  if (result?.structured?.['kind'] !== 'auth-invalid') {
    throw new Error(`結果の kind が auth-invalid ではありません: ${JSON.stringify(result)}`)
  }
})
