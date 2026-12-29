// 共通の振る舞いの Scenario の呼び出しと確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { COMMAND_VERBS } from '../../../../../libs/workflow-core/src/commands-shared/names.js'

import { callLines, callLinesAtOnce, connect, expandText, PROJECTS, readIfExists, snapshotOf, stateOf } from './common-tools-world.js'
import type { Result } from './common-tools-world.js'

const NAMES = z.array(z.looseObject({ name: z.string() }))
const STRINGS = z.array(z.string())

// 呼び出し

const CALLS = [
  'MCP のクライアントが `project_list` を、`directory` に `alpha` の絶対パスを指定した入力と、`{"directory": "beta"}` で 1 回ずつ呼び出す',
  'MCP のクライアントが `project_list` を、`directory` に `src` の絶対パスを指定して呼び出す',
  'MCP のクライアントが `project_list` を、`directory` に別のリポジトリを指定して呼び出し、その後に `{}` で呼び出す',
  'MCP のクライアントが `session_show` を、`directory` にそのリポジトリの絶対パスを指定して呼び出す',
  'MCP のクライアントが `project_list` を、`directory` にそれぞれのパスを指定して 1 回ずつ呼び出す',
  'MCP のクライアントが `project_list` を、`directory` にそのディレクトリを指定して呼び出す',
  'MCP のクライアントがプラグインのディレクトリでサーバを起動し、`session_show` を `{"directory": "."}` で呼び出す',
  'MCP のクライアントが `project_list` を `{}` で呼び出す',
  'MCP のクライアントがプラグインのディレクトリでサーバを起動し、`project_list` を `{}` で呼び出す',
  'MCP のクライアントが `session_show` を `{"directory": "."}` で呼び出す',
  'MCP のクライアントが `session_finish` を、`pr_ref` が `21` で、`reads` にその結果を指定した入力で呼び出す',
  'MCP のクライアントが `session_finish` を、`pr_ref` が `21`、`repo` が `acme/demo` で、`reads` にその結果を指定した入力で呼び出す',
  'クライアントが `project_get` を `{"key": "foo"}` で呼び出す',
  'クライアントが `branch_check` を、`branch` を省略して呼び出す',
  'クライアントが `project_list` を `{"repo": "invalid"}` で呼び出す',
  'クライアントが `pr_check` を、`method` に `delete` を指定して呼び出す',
  'クライアントが `app_create` を `{"repos": ["acme/a", "other/b"], "owner_type": "organization"}` で呼び出す',
  'MCP のクライアントが次の入力でツールを 1 行ずつ呼び出す',
  'MCP のクライアントが `project_get` を `{"key": "aggregation_repo"}` で呼び出す',
  'MCP のクライアントが `feat/demo/12` で `pr_restack` を呼び出す',
  'MCP のクライアントが次の表の入力でツールを呼び出す',
  'MCP のクライアントが `project_list` を `{}` で、`session_show` を `{"directory": "."}` で呼び出す',
  'MCP のクライアントが `project_activate` を、`host` に `github.com` を指定して呼び出す',
  'エージェントが `project_get` を、`key` を省略した次の入力で呼び出す',
  'MCP のクライアントが `project_activate` を、ボードの読み取りの結果を指定して呼び出す',
  'MCP のクライアントが `project_activate` を、それぞれの形式の結果を `reads` に指定して呼び出す',
  'MCP のクライアントが `project_list` を `{"dir": "."}` で呼び出す',
  'MCP のクライアントが `project_activate` を、`reads.fields` に `{"foo": 1}` を指定して呼び出す',
  'MCP のクライアントが `session_start` を次の入力で呼び出す',
]

for (const sentence of CALLS) {
  // 文をそのまま照合する。Cucumber expression の特殊文字は使わせない。
  // eslint-disable-next-line security/detect-non-literal-regexp -- 上の固定の文だけから作る
  When(new RegExp(`^${sentence.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)}$`, 'u'), { timeout: 120_000 }, async function (this: World, input: string) {
    await callLines(this, input)
  })
}

// ワークフローの実行の完了を待つ
When('MCP のクライアントが、`pr_attachment_render` を、`files` に `report.md`、`destination` に `out` を指定して呼び出す', { timeout: 25 * 60_000 }, async function (this: World, input: string) {
  await callLines(this, input, 20 * 60_000)
})

When('MCP のクライアントがサーバに接続する', async function (this: World, input: string) {
  this.attach(input, 'text/plain')
  await connect(this)
})

When('MCP のクライアントが `project_list` を、`directory` に `alpha` と `beta` を指定した入力で、1 件目の結果を待たずに 2 件目を呼び出す', { timeout: 120_000 }, async function (this: World, input: string) {
  await callLinesAtOnce(this, input)
})

// 呼び出しの前の、リポジトリのファイルとブランチ
const BEFORE = new WeakMap<World, ReturnType<typeof snapshotOf>>()

function repositoryOf(world: World): string {
  const repository = stateOf(world).server?.cwd
  if (repository === undefined) throw new Error('Git リポジトリがありません')
  return repository
}

When('MCP のクライアントが `project_list`・`project_get`・`session_show` を 1 回ずつ呼び出す', { timeout: 120_000 }, async function (this: World, input: string) {
  BEFORE.set(this, snapshotOf(repositoryOf(this)))
  await callLines(this, input)
})

interface Listed {
  readonly name: string
  readonly readOnlyHint: boolean | undefined
  readonly openWorldHint: boolean | undefined
}

// tools/list が返したツール
const LISTED = new WeakMap<World, readonly Listed[]>()

When('クライアントが `tools\\/list` を次の入力で呼び出す', async function (this: World, input: string) {
  this.attach(input, 'application/json')
  const client = await connect(this)
  const { tools } = await client.listTools()
  LISTED.set(this, tools.map(tool => ({ name: tool.name, readOnlyHint: tool.annotations?.readOnlyHint, openWorldHint: tool.annotations?.openWorldHint })))
})

// 確認

Then('ツールの一覧に `project_link`・`project_set`・`project_unset` が含まれない', function (this: World) {
  const names = (LISTED.get(this) ?? []).map(tool => tool.name)
  assert.ok(names.includes('project_activate'), names.join(', '))
  assert.deepEqual(names.filter(name => ['project_link', 'project_set', 'project_unset'].includes(name)), [])
})

// プロジェクトの設定のディレクトリのファイルと内容
function configsOf(repository: string): Record<string, string> {
  return Object.fromEntries(Object.entries(snapshotOf(repository).files).filter(([file]) => file.startsWith(`${PROJECTS}/`)))
}

function resultAt(world: World, index = -1): Result {
  const result = stateOf(world).results.at(index)
  if (result === undefined) throw new Error('ツールの結果がありません')
  return result
}

function succeeded(world: World): Result {
  const result = resultAt(world)
  assert.notEqual(result.isError, true, JSON.stringify(result))
  return result
}

function failureOf(result: Result): { isError: boolean | undefined, kind: unknown } {
  return { isError: result.isError, kind: result.structuredContent['kind'] }
}

function detailOf(world: World): unknown {
  return resultAt(world).structuredContent['detail']
}

function projectNames(result: Result): string[] {
  return NAMES.parse(result.structuredContent['projects']).map(project => project.name)
}

function firstText(result: Result): string | undefined {
  return result.content[0]?.text
}

function lastJson(result: Result): unknown {
  return JSON.parse(result.content.at(-1)?.text ?? '')
}

Then(/^(\d+) 回目の結果の projects が 1 件で、name が `([^`]+)` になる$/u, function (this: World, index: string, name: string) {
  const result = resultAt(this, Number(index) - 1)
  assert.deepEqual(projectNames(result), [name])
})

Then(/^結果の projects が 1 件で、name が `([^`]+)` になる$/u, function (this: World, name: string) {
  assert.deepEqual(projectNames(resultAt(this)), [name])
})

Then(/^isError が無く、結果の repository が `([^`]+)` になる$/u, function (this: World, repository: string) {
  assert.equal(succeeded(this).structuredContent['repository'], repository)
})

Then(/^結果の repository が `([^`]+)` になる$/u, function (this: World, repository: string) {
  assert.equal(succeeded(this).structuredContent['repository'], repository)
})

Then('どの URL でも、結果の repository が `pecotcraft\\/pecot` になる', function (this: World) {
  const { results, variants } = stateOf(this)
  assert.deepEqual(results.map(result => result.structuredContent['repository']), variants.map(() => 'pecotcraft/pecot'))
})

Then(/^(?:どちらの|どの)結果も isError が true で、kind が ([a-z-]+) になる$/u, function (this: World, kind: string) {
  const { results } = stateOf(this)
  assert.ok(results.length >= 2)
  assert.deepEqual(results.map(result => failureOf(result)), results.map(() => ({ isError: true, kind })))
})

Then(/^isError が true で、kind が ([a-z-]+) になる$/u, function (this: World, kind: string) {
  assert.deepEqual(failureOf(resultAt(this)), { isError: true, kind })
})

Then('isError が true になる', function (this: World) {
  assert.equal(resultAt(this).isError, true)
})

Then(/^kind が `([a-z-]+)` になる$/u, function (this: World, kind: string) {
  assert.equal(resultAt(this).structuredContent['kind'], kind)
})

Then(/^detail に、`([^`]+)` が含まれる$/u, function (this: World, part: string) {
  const detail = String(resultAt(this).structuredContent['detail'])
  assert.ok(detail.includes(part), detail)
})

Then(/^detail に、`([^`]+)` とワークフローの実行の URL が含まれる$/u, function (this: World, part: string) {
  const detail = String(resultAt(this).structuredContent['detail'])
  assert.ok(detail.includes(part) && /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+/u.test(detail), detail)
})

Then('どちらの detail も `invalid input: directory: ` で始まる', function (this: World) {
  const prefixes = stateOf(this).results.map(result => String(result.structuredContent['detail']).slice(0, 'invalid input: directory: '.length))
  assert.deepEqual(prefixes, ['invalid input: directory: ', 'invalid input: directory: '])
})

Then(/^detail が `([^`]+)` になる$/u, function (this: World, detail: string) {
  assert.equal(detailOf(this), expandText(this, detail))
})

Then(/^detail が次の(?: [23] 行|文)になる$/u, function (this: World, detail: string) {
  assert.equal(detailOf(this), expandText(this, detail))
})

Then(/^detail の候補の行が `([^`]+)` になる$/u, function (this: World, line: string) {
  const candidates = String(detailOf(this)).split('\n').map(text => text.trim()).filter(text => text.startsWith('Git repositories directly under '))
  assert.deepEqual(candidates, [expandText(this, line)])
})

Then(/^detail に、`([^`]+)` の案内がある$/u, function (this: World, line: string) {
  assert.ok(String(detailOf(this)).split('\n').map(text => text.trim()).includes(line), String(detailOf(this)))
})

Then('detail が次の 2 つの文を含む', function (this: World, parts: string) {
  const detail = String(detailOf(this))
  assert.deepEqual(parts.split('\n').filter(part => !detail.includes(part)), [], detail)
})

Then('detail が `invalid input: method: ` で始まる 1 行になる', function (this: World) {
  assert.match(String(detailOf(this)), /^invalid input: method: [^\n]+$/u)
})

Then('instructions が次の文を含む', async function (this: World, expected: string) {
  const client = await connect(this)
  const instructions = client.getInstructions() ?? ''
  assert.ok(instructions.includes(expandText(this, expected)), instructions)
})

Then(/^isError が無く、結果の currentBranch が開発ブランチ `([^`]+)` になる$/u, function (this: World, branch: string) {
  assert.equal(succeeded(this).structuredContent['currentBranch'], branch)
})

Then(/^isError が無く、warnings が `(\[.+\])` になる$/u, function (this: World, warnings: string) {
  assert.deepEqual(succeeded(this).structuredContent['warnings'], STRINGS.parse(JSON.parse(warnings)))
})

Then('どちらの detail も次の 2 行になり、`error: ` で始まらない', function (this: World, detail: string) {
  const { results } = stateOf(this)
  assert.ok(!detail.startsWith('error: '))
  assert.deepEqual(results.map(result => result.structuredContent['detail']), [detail, detail])
})

Then('kind と detail が structuredContent の最上位にある', function (this: World) {
  const keys = stateOf(this).results.map(result => ['kind', 'detail'].filter(key => Object.hasOwn(result.structuredContent, key)))
  assert.deepEqual(keys, [['kind', 'detail'], ['kind', 'detail']])
})

Then('content の最初の text が detail と同じ 2 行になる', function (this: World) {
  const { results } = stateOf(this)
  assert.deepEqual(results.map(result => firstText(result)), results.map(result => result.structuredContent['detail']))
})

Then('structuredContent の最上位の branch が `feat\\/demo\\/12`、base が `feat\\/demo\\/11` になる', function (this: World) {
  const { branch, base } = resultAt(this).structuredContent
  assert.deepEqual({ branch, base }, { branch: 'feat/demo/12', base: 'feat/demo/11' })
})

Then('structuredContent の最上位の outcome が `conflict`、conflicts が `["upper.txt"]` になる', function (this: World) {
  const { outcome, conflicts } = resultAt(this).structuredContent
  assert.deepEqual({ outcome, conflicts }, { outcome: 'conflict', conflicts: ['upper.txt'] })
})

Then(/^isError が無く、最初の text が `([^`]+)` になる$/u, function (this: World, text: string) {
  assert.equal(firstText(succeeded(this)), expandText(this, text))
})

Then(/^structuredContent が (\{.+\}) を含む$/u, function (this: World, expected: string) {
  const values = z.record(z.string(), z.unknown()).parse(JSON.parse(expected))
  const actual = Object.entries(resultAt(this).structuredContent).filter(([key]) => Object.hasOwn(values, key))
  assert.deepEqual(Object.fromEntries(actual), values)
})

Then('`project_list` の最初の text が `=== Projects ===` になり、projects が 2 件の設定を返す', function (this: World) {
  const result = resultAt(this, 0)
  assert.equal(firstText(result), '=== Projects ===')
  assert.deepEqual(projectNames(result), ['ghes.example.com_acme_board_acme', 'ghes.example.com_acme_other_acme'])
})

Then('`session_show` の最初の text が `# Session status` になる', function (this: World) {
  assert.equal(firstText(resultAt(this, 1)), '# Session status')
})

Then('isError が無く、最初の text が `=== Projects ===` で、projects が `[]` になる', function (this: World) {
  const result = succeeded(this)
  assert.deepEqual({ text: firstText(result), projects: result.structuredContent['projects'] }, { text: '=== Projects ===', projects: [] })
})

Then('content の最後の text を JSON として読んだ値が、structuredContent と一致する', function (this: World) {
  const result = resultAt(this)
  assert.deepEqual(lastJson(result), result.structuredContent)
})

Then('isError が無く、結果に baseBranch が無い', function (this: World) {
  assert.equal(Object.hasOwn(succeeded(this).structuredContent, 'baseBranch'), false)
})

Then('結果の warnings が次の 2 行の文 1 件になる', function (this: World, warning: string) {
  assert.deepEqual(resultAt(this).structuredContent['warnings'], [warning])
})

Then('結果の configPath がその設定ファイルの絶対パスになる', function (this: World) {
  assert.equal(succeeded(this).structuredContent['configPath'], stateOf(this).names.get('<設定ファイルの絶対パス>'))
})

Then('結果の change が `create` で、configPath が作成した設定ファイルの絶対パスになる', function (this: World) {
  const { change, configPath } = succeeded(this).structuredContent
  const file = path.join(stateOf(this).project, '.pecot/config/projects/ghes.example.com_acme_1.json')
  assert.deepEqual({ change, configPath }, { change: 'create', configPath: file })
  assert.notEqual(readIfExists(file), undefined)
})

Then('2 回の structuredContent が一致する', function (this: World) {
  assert.deepEqual(resultAt(this, 1).structuredContent, resultAt(this, 0).structuredContent)
})

Then('2 回の呼び出しが作成した設定ファイルの内容が一致する', function (this: World) {
  const [first, second] = stateOf(this).saved
  assert.ok(first !== undefined && first !== '')
  assert.equal(second, first)
})

Then('detail の 1 行目が次の文になる', function (this: World, expected: string) {
  assert.equal(String(detailOf(this)).split('\n', 1)[0], expected)
})

Then('結果に `problems` が無い', function (this: World) {
  assert.equal(Object.hasOwn(resultAt(this).structuredContent, 'problems'), false)
})

Then('リポジトリに、プロジェクトの設定ファイルが作成されない', function (this: World) {
  const directory = path.join(stateOf(this).project, PROJECTS)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリの下
  assert.equal(existsSync(directory), false)
})

Then('isError が無い', function (this: World) {
  succeeded(this)
})

Then('isError が無く、結果の change が `create` になる', function (this: World) {
  assert.equal(succeeded(this).structuredContent['change'], 'create')
})

// ツールの注釈

function readOnlyVerbs(): string[] {
  return COMMAND_VERBS.filter(verb => verb.readOnly === true).map(verb => verb.name)
}

function hintsOf(world: World, isReadOnlyVerb: boolean): (boolean | undefined)[] {
  const verbs = readOnlyVerbs()
  const tools = (LISTED.get(world) ?? []).filter(tool => verbs.includes(tool.name.split('_').at(-1) ?? '') === isReadOnlyVerb)
  assert.ok(tools.length > 0)
  return tools.map(tool => tool.readOnlyHint)
}

Then(/^名前の動詞が (.+) のツールの readOnlyHint が、どれも true になる$/u, function (this: World, verbs: string) {
  assert.deepEqual(verbs.replaceAll('`', '').split('・'), readOnlyVerbs())
  const hints = hintsOf(this, true)
  assert.deepEqual(hints, hints.map(() => true))
})

Then('ほかのツールの readOnlyHint が、どれも false になる', function (this: World) {
  const hints = hintsOf(this, false)
  assert.deepEqual(hints, hints.map(() => false))
})

function openWorldOf(world: World, names: string): [string, boolean | undefined][] {
  const listed = LISTED.get(world) ?? []
  return names.replaceAll('`', '').split('・').map((name) => {
    const tool = listed.find(item => item.name === name)
    assert.ok(tool !== undefined, `${name} が一覧に無い`)
    return [name, tool.openWorldHint]
  })
}

Then(/^(.+) の openWorldHint が、無いか true になる$/u, function (this: World, names: string) {
  assert.deepEqual(openWorldOf(this, names).filter(([, hint]) => hint === false), [])
})

Then(/^(.+) の openWorldHint が false になる$/u, function (this: World, names: string) {
  assert.deepEqual(openWorldOf(this, names).filter(([, hint]) => hint !== false), [])
})

// リポジトリの変化

Then('リポジトリのファイルの一覧と内容が、`.pecot` の下も含めて、呼び出しの前から変化しない', function (this: World) {
  for (const result of stateOf(this).results) assert.notEqual(result.isError, true, JSON.stringify(result))
  assert.deepEqual(snapshotOf(repositoryOf(this)).files, BEFORE.get(this)?.files)
})

Then('ブランチの一覧と先頭の commit が、呼び出しの前から変化しない', function (this: World) {
  assert.equal(snapshotOf(repositoryOf(this)).branches, BEFORE.get(this)?.branches)
})

Then('プロジェクトの設定ファイルの内容が、呼び出しの前から変化しない', function (this: World) {
  const before: unknown = JSON.parse(stateOf(this).saved[0] ?? '{}')
  assert.notDeepEqual(before, {})
  assert.deepEqual(configsOf(repositoryOf(this)), before)
})
