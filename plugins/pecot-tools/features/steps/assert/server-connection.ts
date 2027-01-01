/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ（リポの外）の中 */
import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { isCallToolResult } from '@modelcontextprotocol/client'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { ALLOWLIST } from '../../../cli/src/mcp/tools/index.js'
import { loadVersionFromPluginJson } from '../../../cli/src/version.js'
import { CLI_DIST, PLUGIN_MANIFEST } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { SSO_TOOL_NAMES } from '../../../cli/tests/_helpers/sso-tool-names.js'
import { assertFailed } from './failure-guidance.js'
import { callsOf, callTool, clientOf, listToolNames, scenarioDirectory, serverOf, sessionOf, type Session } from './session.js'

const SERVER_NAME = 'pecot-tools'
const LEGACY_VERSION = '2025-11-25'
const MODERN_VERSION = '2026-07-28'
const CLIENT_INFO = { name: 'pecot-tools-features', version: '0.0.0' }
const EXPECTED_TOOL_NAMES = [...SSO_TOOL_NAMES, ...ALLOWLIST.map(entry => entry.toolName)]
const NOT_READ_ONLY_TOOL_NAMES = ['aws_sso_login', 'aws_athena_start_query_execution']
const INVALID_PARAMS_CODE = -32_602
const SELF_EXIT_BUDGET_MS = 2000
const MALFORMED_MESSAGE = '{"jsonrpc":"2.0","foo":1}'

function assertServerInfo(serverInfo: unknown): void {
  assert.ok(isRecord(serverInfo), 'serverInfo がありません')
  assert.equal(serverInfo['name'], SERVER_NAME)
  assert.equal(serverInfo['version'], loadVersionFromPluginJson(PLUGIN_MANIFEST))
}

function assertInvalidParameters(error: unknown): void {
  assert.ok(isRecord(error), `JSON-RPC のエラーになりません: ${String(error)}`)
  assert.equal(error['code'], INVALID_PARAMS_CODE)
}

async function sendRequest(session: Session, id: number, method: string, parameters: Readonly<Record<string, unknown>>): Promise<void> {
  await serverOf(session).send(JSON.stringify({ jsonrpc: '2.0', id, method, params: parameters }))
}

/**
2025-11-25 のプロトコルで接続を開始する
*/
async function initialize(session: Session, id: number): Promise<void> {
  await sendRequest(session, id, 'initialize', { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT_INFO })
  assert.ok('result' in (serverOf(session).response(id) ?? {}), 'initialize が失敗しました')
  await serverOf(session).send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))
}

function rawResultOf(session: Session, id: number): Readonly<Record<string, unknown>> {
  const response: unknown = serverOf(session).response(id)
  if (!isRecord(response) || !isRecord(response['result'])) throw new Error(`id ${String(id)} の呼び出しが成功していません: ${JSON.stringify(response)}`)
  return response['result']
}

function assertExit(session: Session, code: number): void {
  const server = serverOf(session)
  assert.equal(server.exit?.code, code, server.stderr())
}

Given('クライアントに、pecot-tools のサーバが登録されている', function (this: AssertWorld) {
  sessionOf(this).launch = {}
})

Given('クライアントに、不要な引数を付けた、pecot-tools のサーバが登録されている', function (this: AssertWorld) {
  sessionOf(this).launch = { extraArguments: ['mcp'] }
})

Given('利用者の環境に、パッケージマネージャが作成した、サーバへのリンクがある', function (this: AssertWorld) {
  const session = sessionOf(this)
  const root = scenarioDirectory(session, 'npx')
  const binDirectory = path.join(root, 'node_modules', '.bin')
  mkdirSync(binDirectory, { recursive: true })
  const entry = path.join(binDirectory, 'pecot-tools-mcp')
  symlinkSync(path.relative(binDirectory, CLI_DIST), entry)
  session.launch = { entry, cwd: root }
})

Given(/^(?:クライアント|エージェント)が、pecot-tools に接続している$/, async function (this: AssertWorld) {
  await clientOf(sessionOf(this))
})

Given('クライアントが、プロトコルのバージョンを {word} に固定している', function (this: AssertWorld, version: string) {
  sessionOf(this).protocolVersion = version
})

Given('クライアントが、プロトコルのバージョン {word} で接続している', function (this: AssertWorld, version: string) {
  // サーバには起動するときに awscli の状態を渡すので、接続は、次の Given の後の最初の呼び出しで行う
  const session = sessionOf(this)
  if (version === MODERN_VERSION) session.protocolVersion = version
  else assert.equal(version, LEGACY_VERSION)
})

Given('サーバが、クライアントからの対応するバージョンの問い合わせに応答している', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await sendRequest(session, 1, 'server/discover', {
    _meta: {
      'io.modelcontextprotocol/protocolVersion': MODERN_VERSION,
      'io.modelcontextprotocol/clientInfo': CLIENT_INFO,
      'io.modelcontextprotocol/clientCapabilities': {},
    },
  })
  assert.ok('result' in (serverOf(session).response(1) ?? {}), 'server/discover が失敗しました')
})

Given('サーバが、クライアントの接続に応答している', async function (this: AssertWorld) {
  await initialize(sessionOf(this), 1)
})

Given('pecot-tools のサーバが起動している', function (this: AssertWorld) {
  serverOf(sessionOf(this))
})

When('クライアントが、サーバに接続する', async function (this: AssertWorld) {
  await clientOf(sessionOf(this))
})

When('クライアントが、公開されているツールの一覧を取得する', async function (this: AssertWorld) {
  await listToolNames(sessionOf(this))
})

When('クライアントが、pecot-tools の外のディレクトリで、リンクからサーバを起動して接続する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  assert.equal(path.relative(session.launch.cwd ?? '', session.launch.entry ?? ''), 'node_modules/.bin/pecot-tools-mcp')
  await clientOf(session)
})

When('クライアントが、同じ通信路で、プロトコルのバージョン {word} の接続を開始し、アカウントを確認する', async function (this: AssertWorld, version: string) {
  assert.equal(version, LEGACY_VERSION)
  const session = sessionOf(this)
  await initialize(session, 2)
  const call = { name: 'aws_sts_get_caller_identity', arguments: { region: 'ap-northeast-1' } }
  await sendRequest(session, 3, 'tools/call', call)
  const result = rawResultOf(session, 3)
  assert.ok(isCallToolResult(result), JSON.stringify(result))
  session.calls.push({ ...call, result })
})

When('クライアントが、サーバに接続してツールの一覧を取得し、接続を閉じる', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await initialize(session, 1)
  await sendRequest(session, 2, 'tools/list', {})
  await serverOf(session).closeInput()
})

When('クライアントが、形式に違反するメッセージと、公開されていないツールの呼び出しを送信し、接続を閉じる', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await serverOf(session).send(MALFORMED_MESSAGE)
  await sendRequest(session, 2, 'tools/call', { name: 'no_such_tool', arguments: {} })
  await serverOf(session).closeInput()
})

When(/^クライアントが、サーバ(?:を停止する|に SIGTERM を送信する)$/, async function (this: AssertWorld) {
  await serverOf(sessionOf(this)).kill('SIGTERM')
})

When('クライアントが、接続を閉じる', async function (this: AssertWorld) {
  await serverOf(sessionOf(this)).closeInput()
})

When('クライアントが、実行中の呼び出しをキャンセルする', async function (this: AssertWorld) {
  const { running } = sessionOf(this)
  assert.ok(running !== undefined, '実行中の呼び出しがありません')
  running.controller.abort()
  const settled = await running.settled
  assert.ok(settled instanceof Error, 'キャンセルした呼び出しが結果を返しました')
})

When('エージェントが、EC2 のインスタンスの削除と、SSO のログアウトを、1 つずつ呼び出す', async function (this: AssertWorld) {
  for (const name of ['ec2_terminate_instances', 'aws_sso_logout']) await callTool(sessionOf(this), name, {})
})

Then('サーバの名前が pecot-tools で、バージョンがプラグインと同じになる', async function (this: AssertWorld) {
  const client = await clientOf(sessionOf(this))
  assertServerInfo(client.getServerVersion())
})

Then('接続のエラーが報告されない', function (this: AssertWorld) {
  assert.deepEqual(sessionOf(this).connectionErrors, [])
})

Then(/^(?:ツールが、ログインの開始・ログインの状態・許可した AWS の操作の順に並ぶ|公開しているすべてのツールが返る)$/, function (this: AssertWorld) {
  assert.deepEqual(sessionOf(this).toolNames, EXPECTED_TOOL_NAMES)
})

Then('接続のプロトコルのバージョンが、{word} になる', async function (this: AssertWorld, version: string) {
  const client = await clientOf(sessionOf(this))
  assert.equal(client.getNegotiatedProtocolVersion(), version)
})

Then('サーバの名前が pecot-tools で、プロトコルのバージョン {word} の接続になる', function (this: AssertWorld, version: string) {
  const { protocolVersion, serverInfo } = rawResultOf(sessionOf(this), 2)
  assert.equal(protocolVersion, version)
  assertServerInfo(serverInfo)
})

Then('クライアントが接続を閉じると、サーバが正常に終了する', async function (this: AssertWorld) {
  const session = sessionOf(this)
  await serverOf(session).closeInput()
  assertExit(session, 0)
})

Then('サーバが正常に終了する', function (this: AssertWorld) {
  assertExit(sessionOf(this), 0)
})

Then('サーバが、すぐ正常に終了する', function (this: AssertWorld) {
  const session = sessionOf(this)
  assertExit(session, 0)
  const elapsedMs = serverOf(session).exit?.elapsedMs ?? Infinity
  assert.ok(elapsedMs < SELF_EXIT_BUDGET_MS, `終了までに ${String(elapsedMs)} ミリ秒かかりました`)
})

Then('サーバが、SIGTERM を受信したことを示して終了する', function (this: AssertWorld) {
  assertExit(sessionOf(this), 143)
})

Then('標準出力のすべての行が、JSON-RPC のメッセージになる', function (this: AssertWorld) {
  const outputLines = serverOf(sessionOf(this)).outputLines()
  assert.notEqual(outputLines.length, 0)
  for (const line of outputLines) {
    const message: unknown = JSON.parse(line)
    assert.ok(isRecord(message))
    assert.equal(message['jsonrpc'], '2.0')
  }
})

Then('公開されていないツールの呼び出しが、JSON-RPC のエラーになる', function (this: AssertWorld) {
  const response: unknown = serverOf(sessionOf(this)).response(2)
  assert.ok(isRecord(response))
  assertInvalidParameters(response['error'])
})

Then('標準エラー出力に、形式に違反するメッセージの診断が 1 件だけ出力される', function (this: AssertWorld) {
  const errorLines = serverOf(sessionOf(this)).errorLines()
  assert.equal(errorLines.filter(line => line.startsWith('error: ')).length, 1, errorLines.join('\n'))
})

Then('どの操作も、公開されていないツールのエラーになる', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertInvalidParameters(call.error)
})

Then('同じ接続で、エージェントの次の操作に応答する', async function (this: AssertWorld) {
  assertFailed(await callTool(sessionOf(this), 'aws_sso_login_status', {}), 'invalid-input')
})

Then('ログインの開始とクエリの開始のツールが、読み取り専用ではないと通知される', function (this: AssertWorld) {
  const { listedTools } = sessionOf(this)
  assert.deepEqual(
    NOT_READ_ONLY_TOOL_NAMES.map(name => listedTools.find(tool => tool.name === name)?.annotations?.readOnlyHint),
    NOT_READ_ONLY_TOOL_NAMES.map(() => false),
  )
})

Then('ほかのすべてのツールが、読み取り専用と通知される', function (this: AssertWorld) {
  const others = sessionOf(this).listedTools.filter(tool => !NOT_READ_ONLY_TOOL_NAMES.includes(tool.name))
  assert.notEqual(others.length, 0)
  assert.deepEqual(others.filter(tool => tool.annotations?.readOnlyHint !== true).map(tool => tool.name), [])
})
