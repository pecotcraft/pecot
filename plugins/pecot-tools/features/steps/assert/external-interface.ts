/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリと、テストダブルの fixture */
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type DataTable } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { ALLOWLIST } from '../../../cli/src/domain/allowlist.js'
import { loadVersionFromPluginJson } from '../../../cli/src/version.js'
import { compareStrings } from '../../../cli/tests/_helpers/compare-strings.js'
import { FAKE_AWS_FIXTURE_DIR } from '../../../cli/tests/_helpers/fake-aws.js'
import { CLI_DIST, PLUGIN_MANIFEST } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { isRecord } from '../../../cli/tests/_helpers/records.js'
import { SSO_TOOL_NAMES } from '../../../cli/tests/_helpers/sso-tool-names.js'
import { awsConfigPath } from './awscli-environment.js'
import { awscliCalls, callLines, callsOf, callTool, clientOf, installFakeAws, installFakeOutput, lastCallOf, listToolNames, resultOf, scenarioDirectory, serverOf, sessionOf, structuredOf, textsOf, type Session, type ToolCall } from './session.js'

const EXPECTED_TOOL_NAMES = [...SSO_TOOL_NAMES, ...ALLOWLIST.map(entry => entry.toolName)]
const PAGINATED_TOOL_NAMES = ALLOWLIST.filter(entry => entry.pagination === 'max-items').map(entry => entry.toolName)
const NOT_READ_ONLY_TOOL_NAMES = ['aws_sso_login', 'aws_athena_start_query_execution']
const INVALID_PARAMS_CODE = -32_602

// 表の「awscli のエラー」の文と、そのエラーを出力する awscli のテストダブルの fixture
const FAILURE_FIXTURES = new Map([
  ['資格情報が見つからない（Unable to locate credentials）', 'no-credentials'],
  ['プロファイルが見つからない（The config profile could not be found）', 'profile-not-found'],
  ['SSO のトークンの期限が切れている', 'sso-token-expired'],
  ['InvalidClientTokenId', 'invalid-token'],
  ['UnrecognizedClientException', 'unrecognized-client'],
  ['AccessDeniedException', 'access-denied'],
  ['ResourceNotFoundException', 'resource-not-found'],
  ['引数の構文の誤り（終了コード 252）', 'invalid-input'],
])

function assertServerInfo(serverInfo: unknown): void {
  assert.ok(isRecord(serverInfo), 'serverInfo がありません')
  assert.equal(serverInfo['name'], 'pecot-tools')
  assert.equal(serverInfo['version'], loadVersionFromPluginJson(PLUGIN_MANIFEST))
}

function assertSucceeded(call: ToolCall): void {
  assert.equal(resultOf(call).isError, undefined, JSON.stringify(call.result))
}

function assertFailed(call: ToolCall, kind: string): void {
  assert.equal(resultOf(call).isError, true, JSON.stringify(call.result))
  assert.equal(structuredOf(call)['kind'], kind)
}

function assertInvalidParameters(error: unknown): void {
  assert.ok(isRecord(error), `JSON-RPC のエラーになりません: ${String(error)}`)
  assert.equal(error['code'], INVALID_PARAMS_CODE)
}

function assertInputRejected(call: ToolCall): void {
  const result = resultOf(call)
  assert.equal(result.isError, true)
  assert.equal(result.structuredContent, undefined)
  assert.match(textsOf(call).join('\n'), /Input validation error/)
}

/**
awscli が受け取った引数。版の確認は除く
*/
function awscliArguments(session: Session): readonly (readonly string[])[] {
  return awscliCalls(session).filter(arguments_ => arguments_[0] !== '--version')
}

Given('pecot-tools のサーバを、引数を指定せずに起動できる', function (this: AssertWorld) {
  sessionOf(this).launch = {}
})

Given('MCP のクライアントが、pecot-tools のサーバに接続している', async function (this: AssertWorld) {
  await clientOf(sessionOf(this))
})

Given('`node_modules\\/.bin\\/pecot-tools-mcp` が、pecot-tools のサーバへのシンボリックリンクになっている', function (this: AssertWorld) {
  const session = sessionOf(this)
  const root = scenarioDirectory(session, 'npx')
  const binDirectory = path.join(root, 'node_modules', '.bin')
  mkdirSync(binDirectory, { recursive: true })
  const entry = path.join(binDirectory, 'pecot-tools-mcp')
  symlinkSync(path.relative(binDirectory, CLI_DIST), entry)
  session.launch = { entry, cwd: root }
})

Given('MCP のクライアントの登録に、`pecot-tools-mcp mcp` と記載されている', function (this: AssertWorld) {
  sessionOf(this).launch = { extraArguments: ['mcp'] }
})

Given('MCP のクライアントが、プロトコルの版を {word} に固定している', function (this: AssertWorld, version: string) {
  sessionOf(this).protocolVersion = version
})

Given('awscli の `sts get-caller-identity` が、Account が `{int}` の JSON を出力する', function (this: AssertWorld, account: number) {
  installFakeAws(sessionOf(this))
  const output: unknown = JSON.parse(readFileSync(path.join(FAKE_AWS_FIXTURE_DIR, 'sts-get-caller-identity.stdout'), 'utf8'))
  assert.ok(isRecord(output))
  assert.equal(output['Account'], String(account))
})

Given('awscli の `sts get-caller-identity` が、JSON を出力する', function (this: AssertWorld) {
  installFakeAws(sessionOf(this))
})

Given('awscli が、AccessDeniedException で終了する', function (this: AssertWorld) {
  installFakeAws(sessionOf(this), { fixture: 'access-denied' })
})

Given('awscli の `sts get-caller-identity` の出力に、UserId・Account・Arn と `FutureField` がある', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), {
    stdout: JSON.stringify({ UserId: 'AIDAEXAMPLE', Account: '123456789012', Arn: 'arn:aws:iam::123456789012:user/dev', FutureField: 'x' }),
  })
})

Given('awscli が、次の表のエラーのどれかで終了する', function (this: AssertWorld, table: DataTable) {
  const { failures } = sessionOf(this)
  for (const row of table.hashes()) {
    const error = row['awscli のエラー'] ?? ''
    const fixture = FAILURE_FIXTURES.get(error)
    if (fixture === undefined) throw new Error(`awscli のテストダブルに、このエラーの出力がありません: ${error}`)
    failures.push({ fixture, kind: row['kind'] ?? '' })
  }
})

Given('awscli のエラーの形式（`cli_error_format`）が次の表のどれかで、awscli が `InvalidClientTokenId` のエラーをその形式で出力して終了する', function (this: AssertWorld, table: DataTable) {
  const { failures } = sessionOf(this)
  for (const row of table.hashes()) failures.push({ fixture: `invalid-token-${row['エラーの形式'] ?? ''}`, kind: 'auth-invalid' })
})

Given('AWS の設定ファイルと環境変数のどちらにも、資格情報が無い', function (this: AssertWorld) {
  // 接続するときに、空のディレクトリを HOME と設定ファイルの場所にして、資格情報の環境変数を渡さない
  assert.equal(sessionOf(this).client, undefined)
})

Given('AWS の設定ファイルに、`nosuch` のプロファイルが無い', function (this: AssertWorld) {
  const directory = scenarioDirectory(sessionOf(this), 'aws')
  writeFileSync(awsConfigPath(directory), '[profile dev]\nregion = ap-northeast-1\n')
})

Given(/^awscli が、`NextToken` が `([^`]+)` の JSON を出力する$/, function (this: AssertWorld, token: string) {
  // Schedules は、aws_scheduler_list_schedules の outputSchema の必須の項目
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ Schedules: [], NextToken: token }) })
})

Given('awscli が、`NextToken` の無い JSON を出力する', function (this: AssertWorld) {
  installFakeOutput(sessionOf(this), { stdout: JSON.stringify({ ResultSet: { Rows: [] } }) })
})

When('MCP のクライアントが、標準入出力でサーバに接続する', async function (this: AssertWorld, block: string) {
  assert.equal(block, 'initialize')
  await clientOf(sessionOf(this))
})

When('クライアントが `tools\\/list` を呼び出す', async function (this: AssertWorld, block: string) {
  assert.equal(block, 'tools/list')
  await listToolNames(sessionOf(this))
})

When('MCP のクライアントが、pecot-tools の外のディレクトリで、そのシンボリックリンクからサーバを起動して接続する', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  assert.equal(path.relative(session.launch.cwd ?? '', session.launch.entry ?? ''), block)
  await clientOf(session)
})

When('クライアントが、引数 `mcp` を指定してサーバを起動し、`tools\\/list` を呼び出す', async function (this: AssertWorld, block: string) {
  assert.equal(block, 'pecot-tools-mcp mcp\ntools/list')
  await listToolNames(sessionOf(this))
})

When('クライアントがサーバに接続し、`tools\\/list` と `aws_sts_get_caller_identity` を呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  const [first, ...calls] = block.split('\n')
  assert.equal(first, 'tools/list')
  await listToolNames(session)
  await callLines(session, calls.join('\n'))
})

When(/^クライアントが、(?:形式ごとに )?`\w+` を(?:呼び出す| `[^`]+` で呼び出す)$/, async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  if (session.failures.length === 0) await callLines(session, block)
  for (const { fixture } of session.failures) {
    installFakeAws(session, { fixture })
    await callLines(session, block)
  }
})

When(/^クライアントが、`ec2_terminate_instances` と `aws_sso_logout` を、それぞれ `\{\}` で呼び出す$/, async function (this: AssertWorld, block: string) {
  await callLines(sessionOf(this), block)
})

When('クライアントが、`aws_sts_get_caller_identity` を次の入力で 1 行ずつ呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  for (const line of block.split('\n')) {
    const input: unknown = JSON.parse(line)
    assert.ok(isRecord(input))
    await callTool(session, 'aws_sts_get_caller_identity', input)
  }
})

When('クライアントが、次の入力でツールを 1 行ずつ呼び出す', async function (this: AssertWorld, block: string) {
  await callLines(sessionOf(this), block)
})

When('利用者のエージェントが、MCP のクライアントから、22 個のツールを次の入力で 1 行ずつ呼び出す', async function (this: AssertWorld, block: string) {
  const session = sessionOf(this)
  await callLines(session, block)
  const allowed = await listToolNames(session)
  assert.deepEqual(
    session.calls.map(call => call.name).toSorted(compareStrings),
    allowed.filter(name => !SSO_TOOL_NAMES.includes(name)).toSorted(compareStrings),
    '入力の表のツール名が、公開しているツールから SSO の 2 個を除いた名前と一致しません',
  )
})

When(/^利用者のエージェントが、MCP のクライアントから、次の入力でツールを(?: 1 行ずつ)?呼び出す$/, async function (this: AssertWorld, block: string) {
  await callLines(sessionOf(this), block)
})

When(/^利用者のエージェントが、MCP のクライアントから `\w+` を(?: `[^`]+` |、空の `function_name` )で呼び出す$/, async function (this: AssertWorld, block: string) {
  await callLines(sessionOf(this), block)
})

Then('serverInfo の名前が `pecot-tools` で、版が plugin.json の版と一致する', async function (this: AssertWorld) {
  const client = await clientOf(sessionOf(this))
  assertServerInfo(client.getServerVersion())
})

Then('接続のエラーが報告されない', function (this: AssertWorld) {
  assert.deepEqual(sessionOf(this).connectionErrors, [])
})

Then(/^(?:ツール名が、`aws_sso_login`・`aws_sso_login_status`、許可した操作の 22 個の順に並ぶ|(?:`tools\/list` が )?24 個のツール名を返す)$/, function (this: AssertWorld) {
  const { toolNames } = sessionOf(this)
  assert.equal(toolNames.length, 24)
  assert.deepEqual(toolNames, EXPECTED_TOOL_NAMES)
})

Then('ネゴシエーションした版が {word} になり、serverInfo の名前が `pecot-tools` で、版が plugin.json の版と一致する', async function (this: AssertWorld, version: string) {
  const client = await clientOf(sessionOf(this))
  assert.equal(client.getNegotiatedProtocolVersion(), version)
  assertServerInfo(client.getServerVersion())
})

Then('`aws_sts_get_caller_identity` の結果に isError が無く、Account を含む', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assertSucceeded(call)
  assert.equal(structuredOf(call)['Account'], '123456789012')
  assert.ok(!('ok' in structuredOf(call)))
})

Then('どちらの呼び出しも、JSON-RPC のエラー -32602 で失敗する', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertInvalidParameters(call.error)
})

Then('awscli は起動されない', function (this: AssertWorld) {
  assert.deepEqual(awscliCalls(sessionOf(this)), [])
})

Then('{int} 行目の結果が、`Input validation error` と `{word}` を含むエラーになる', function (this: AssertWorld, row: number, name: string) {
  const call = callsOf(sessionOf(this)).at(row - 1)
  assert.ok(call !== undefined, `${String(row)} 行目の結果がありません`)
  assertInputRejected(call)
  assert.ok(textsOf(call).join('\n').includes(name), JSON.stringify(call.result))
})

Then(/^どの結果も、(?:`Input validation error` を含む|入力検証)エラーになる$/, function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertInputRejected(call)
})

Then('どの結果も isError が true で、kind が {word} になる', function (this: AssertWorld, kind: string) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertFailed(call, kind)
})

Then('結果に isError が無い', function (this: AssertWorld) {
  assertSucceeded(lastCallOf(sessionOf(this)))
})

Then('isError が true になる', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assert.equal(resultOf(call).isError, true)
})

Then('awscli が受け取る引数に、`unexpected_key` と `x` が無い', function (this: AssertWorld) {
  const calls = awscliArguments(sessionOf(this))
  assert.equal(calls.length, 1)
  assert.deepEqual(calls.flat().filter(argument => argument.includes('unexpected') || argument === 'x'), [])
})

Then('isError が無く、structuredContent の Account が `{int}` になる', function (this: AssertWorld, account: number) {
  const call = lastCallOf(sessionOf(this))
  assertSucceeded(call)
  assert.equal(structuredOf(call)['Account'], String(account))
  assert.ok(!('ok' in structuredOf(call)))
})

Then('どのツールの結果も、kind が invalid-input でも awscli-missing でもない', function (this: AssertWorld) {
  const rejected = callsOf(sessionOf(this)).filter((call) => {
    const { kind } = structuredOf(call)
    return kind === 'invalid-input' || kind === 'awscli-missing'
  })
  assert.deepEqual(rejected, [])
})

Then('どちらの結果も、kind が {word} になる', function (this: AssertWorld, kind: string) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assert.equal(structuredOf(call)['kind'], kind)
})

Then(/^awscli が、`(--[a-z]+)` の値として、次の JSON を 1 つの引数で受け取る$/, function (this: AssertWorld, option: string, value: string) {
  const received = awscliArguments(sessionOf(this)).filter(arguments_ => arguments_.includes(option))
  assert.equal(received.length, 1, `${option} を受け取った awscli の呼び出しが 1 回ではありません`)
  const [arguments_ = []] = received
  assert.equal(arguments_[arguments_.indexOf(option) + 1], value)
})

Then('どちらの結果も isError が無い', function (this: AssertWorld) {
  const calls = callsOf(sessionOf(this))
  for (const call of calls) assertSucceeded(call)
})

Then('content の 2 つ目の text を JSON として読んだ値が、structuredContent と一致する', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  const [, text = ''] = textsOf(call)
  assert.deepEqual(JSON.parse(text), structuredOf(call))
})

Then('結果に isError が無く、structuredContent に `FutureField` が無い', function (this: AssertWorld) {
  const call = lastCallOf(sessionOf(this))
  assertSucceeded(call)
  assert.deepEqual(Object.keys(structuredOf(call)).toSorted(compareStrings), ['Account', 'Arn', 'UserId', 'warnings'])
})

Then(/^結果の warnings が `(.+)` になる$/, function (this: AssertWorld, warnings: string) {
  const call = lastCallOf(sessionOf(this))
  assert.deepEqual(structuredOf(call)['warnings'], JSON.parse(warnings))
})

Then('isError が true で、kind が表の値になり、detail が kind の値を含む', function (this: AssertWorld) {
  const session = sessionOf(this)
  const actual = callsOf(session).map((call) => {
    const { kind, detail } = structuredOf(call)
    return { isError: resultOf(call).isError, kind, isKindInDetail: String(detail).includes(String(kind)) }
  })
  assert.deepEqual(actual, session.failures.map(({ kind }) => ({ isError: true, kind, isKindInDetail: true })))
})

Then('どの形式でも、isError が true で、kind が {word} になる', function (this: AssertWorld, kind: string) {
  const session = sessionOf(this)
  const actual = callsOf(session).map((call, index) => ({
    fixture: session.failures.at(index)?.fixture,
    isError: resultOf(call).isError,
    kind: structuredOf(call)['kind'],
  }))
  assert.deepEqual(actual, session.failures.map(({ fixture }) => ({ fixture, isError: true, kind })))
})

Then('結果の log に、awscli の標準エラーの出力が含まれる', function (this: AssertWorld) {
  const session = sessionOf(this)
  for (const [index, { fixture }] of session.failures.entries()) {
    const call = callsOf(session).at(index)
    assert.ok(call !== undefined)
    const log = String(structuredOf(call)['log'])
    const stderr = readFileSync(path.join(FAKE_AWS_FIXTURE_DIR, `${fixture}.stderr`), 'utf8')
    // 資格情報の行は値を置き換えて返す。置き換えは情報セキュリティの Rule で確かめる
    const missing = stderr.split('\n').filter(line => !line.includes('aws_session_token') && !log.includes(line))
    assert.deepEqual(missing, [], `${fixture} の標準エラーの行が log にありません`)
  }
})

Then('isError が true で、kind が {word} になる', function (this: AssertWorld, kind: string) {
  assertFailed(lastCallOf(sessionOf(this)), kind)
})

Given('サーバが、クライアントの `server\\/discover` に応答している', async function (this: AssertWorld) {
  await serverOf(sessionOf(this)).send(JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'server/discover',
    params: {
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientInfo': { name: 'pecot-tools-features', version: '0.0.0' },
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    },
  }))
  assert.ok('result' in (serverOf(sessionOf(this)).response(1) ?? {}), 'server/discover が失敗しました')
})

Given('サーバが、クライアントの `initialize` に応答している', async function (this: AssertWorld) {
  const server = serverOf(sessionOf(this))
  await server.send(JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'pecot-tools-features', version: '0.0.0' } },
  }))
  assert.ok('result' in (server.response(1) ?? {}), 'initialize が失敗しました')
  await server.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))
})

Given('pecot-tools のサーバを起動している', function (this: AssertWorld) {
  serverOf(sessionOf(this))
})

When('クライアントが、同じ接続で `initialize` を送り、その後に `aws_sts_get_caller_identity` を呼び出す', async function (this: AssertWorld, block: string) {
  for (const line of block.split('\n')) await serverOf(sessionOf(this)).send(line)
})

When(/^クライアントが(?: `initialize` と `tools\/list` |、`\{"jsonrpc":"2\.0","foo":1\}` の行と、`no_such_tool` の `tools\/call` )を送り、標準入力を閉じる$/, async function (this: AssertWorld, block: string) {
  const server = serverOf(sessionOf(this))
  for (const line of block.split('\n')) await server.send(line)
  await server.closeInput()
})

function rawResultOf(session: Session, id: number): Readonly<Record<string, unknown>> {
  const response: unknown = serverOf(session).response(id)
  if (!isRecord(response) || !isRecord(response['result'])) throw new Error(`id ${String(id)} の呼び出しが成功していません: ${JSON.stringify(response)}`)
  return response['result']
}

Then('`initialize` の応答の protocolVersion が `{word}` で、serverInfo の名前が `pecot-tools` になる', function (this: AssertWorld, version: string) {
  const { protocolVersion, serverInfo } = rawResultOf(sessionOf(this), 2)
  assert.equal(protocolVersion, version)
  assertServerInfo(serverInfo)
})

Then('`aws_sts_get_caller_identity` の結果が Account を含む', function (this: AssertWorld) {
  const { isError, structuredContent } = rawResultOf(sessionOf(this), 3)
  assert.equal(isError, undefined)
  assert.ok(isRecord(structuredContent))
  assert.equal(structuredContent['Account'], '123456789012')
})

Then('標準入力を閉じると、サーバが終了コード {int} で終了する', async function (this: AssertWorld, code: number) {
  const server = serverOf(sessionOf(this))
  const exit = await server.closeInput()
  assert.equal(exit.code, code, server.stderr())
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

Then('`no_such_tool` の呼び出しに、JSON-RPC のエラー -32602 を返す', function (this: AssertWorld) {
  const response: unknown = serverOf(sessionOf(this)).response(2)
  assert.ok(isRecord(response))
  assertInvalidParameters(response['error'])
})

Then('標準エラーに、形式に違反する行の診断が 1 件だけ出力される', function (this: AssertWorld) {
  const errorLines = serverOf(sessionOf(this)).errorLines()
  assert.equal(errorLines.filter(line => line.startsWith('error: ')).length, 1, errorLines.join('\n'))
})

Then(/^どの結果も、structuredContent の `nextToken` が `([^`]+)` になる$/, function (this: AssertWorld, token: string) {
  const calls = callsOf(sessionOf(this))
  const names = calls.map(call => call.name)
  assert.deepEqual(names.toSorted(compareStrings), PAGINATED_TOOL_NAMES.toSorted(compareStrings))
  for (const call of calls) assert.equal(structuredOf(call)['nextToken'], token, call.name)
})

Then('結果の structuredContent に `nextToken` がある', function (this: AssertWorld) {
  const { nextToken } = structuredOf(lastCallOf(sessionOf(this)))
  assert.ok(typeof nextToken === 'string' && nextToken !== '', String(nextToken))
})

Then('結果の structuredContent に `nextToken` が無い', function (this: AssertWorld) {
  const structured = structuredOf(lastCallOf(sessionOf(this)))
  assert.ok(!Object.hasOwn(structured, 'nextToken'), JSON.stringify(structured))
})

Then('`aws_sso_login` と `aws_athena_start_query_execution` の `readOnlyHint` が false になる', function (this: AssertWorld) {
  const { listedTools } = sessionOf(this)
  assert.deepEqual(
    NOT_READ_ONLY_TOOL_NAMES.map(name => listedTools.find(tool => tool.name === name)?.annotations?.readOnlyHint),
    NOT_READ_ONLY_TOOL_NAMES.map(() => false),
  )
})

Then('ほかのすべてのツールの `readOnlyHint` が true になる', function (this: AssertWorld) {
  const others = sessionOf(this).listedTools.filter(tool => !NOT_READ_ONLY_TOOL_NAMES.includes(tool.name))
  assert.notEqual(others.length, 0)
  assert.deepEqual(others.filter(tool => tool.annotations?.readOnlyHint !== true).map(tool => tool.name), [])
})
