/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { execFileSync } from 'node:child_process'
import path from 'node:path'

import { Client } from '@modelcontextprotocol/client'
import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { missingServerTools } from '../../../../../../../libs/scenario-runs/src/domain/server-tools.js'
import { lastInit } from '../../../../../../../libs/scenario-runs/src/domain/stream.js'
import { serverToolsOptions } from '../../../../../../../libs/scenario-runs/src/infra/released-definition.js'
import { drainStderr, makeTransport } from '../../../_helpers/mcp-stdio.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../../../..')
const PROFILE = 'pecot'
const CALL_TIMEOUT_MS = 120_000

interface ToolResult {
  readonly name: string
  readonly isError: boolean
  readonly structured: Readonly<Record<string, unknown>> | undefined
}

// Scenario ごとの World に、呼んだ結果を結びつける
const toolResults = new WeakMap<AssertWorld, ToolResult>()

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// aws の CLI・資格情報・設定を読むので、PATH と AWS_ の変数をサーバに渡す
function awsEnvironment(): Record<string, string> {
  const passed = Object.entries(process.env).filter((entry): entry is [string, string] => entry[0].startsWith('AWS_') && entry[1] !== undefined)
  return { ...Object.fromEntries(passed), PATH: process.env['PATH'] ?? '' }
}

function resultOf(world: AssertWorld, name: string): ToolResult {
  const result = toolResults.get(world)
  if (result?.name !== name) throw new Error(`${name} を呼んだ結果がありません: ${JSON.stringify(result)}`)
  return result
}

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
  const transport = makeTransport(awsEnvironment())
  const stderr = drainStderr(transport.stderr)
  const client = new Client({ name: 'pecot-cuj', version: '0.0.0' })
  try {
    await client.connect(transport)
    const result = await client.callTool({ name, arguments: { ...request['arguments'] } }, { timeout: CALL_TIMEOUT_MS })
    const structured = isRecord(result.structuredContent) ? result.structuredContent : undefined
    toolResults.set(this, { name, isError: result.isError === true, structured })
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

Then('最後の system\\/init の tools に、pecot-tools の許可リストのツールがすべて並ぶ', function (this: AssertWorld) {
  const { ref, missing } = missingServerTools(lastInit(this.lines), serverToolsOptions(REPO_ROOT, 'pecot-tools'))
  if (missing.length > 0) throw new Error(`最後の system/init の tools に、${ref} の定義書の pecot-tools のツールが欠けています: ${missing.join(', ')}`)
})
