// 共通の振る舞いの Scenario の呼び出しと確認
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
import assert from 'node:assert/strict'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { COMMAND_VERBS } from '../../../../../libs/workflow-core/src/commands-shared/names.js'

import { assertProblems, branchCall, problemsOf } from './check-problems.js'
import { boardReads, mergedReadsOf, STRUCTURED_FIELDS, TEXT_FIELDS } from './common-tools-given.js'
import { callTools, callToolsAtOnce, connect, git, pathOf, PROJECTS, readIfExists, snapshotOf, stateOf } from './common-tools-world.js'
import type { Result, ToolCall } from './common-tools-world.js'
import { issueReadsOf } from './issue-reads.js'

const NAMES = z.array(z.looseObject({ name: z.string() }))
const STRINGS = z.array(z.string())

// 呼び出し

function agentCalls(sentence: string, calls: (world: World) => readonly ToolCall[]): void {
  When(`エージェントが、${sentence}`, { timeout: 120_000 }, async function (this: World) {
    await callTools(this, calls(this))
  })
}

function listCall(arguments_: ToolCall['arguments'] = {}): ToolCall {
  return { name: 'project_list', arguments: arguments_ }
}

function getCall(arguments_: ToolCall['arguments'] = {}): ToolCall {
  return { name: 'project_get', arguments: arguments_ }
}

const SHOW: ToolCall = { name: 'session_show', arguments: { directory: '.' } }
const AGGREGATION = { key: 'aggregation_repo' }

agentCalls('プロジェクトの設定の一覧を取得する', () => [listCall()])
agentCalls('`directory` を省略して、プロジェクトの設定の一覧を取得する', () => [listCall()])
agentCalls('`alpha` の絶対パスと `beta` の相対パスを `directory` に指定して、プロジェクトの設定の一覧を 1 回ずつ取得する', world => [listCall({ directory: pathOf(world, 'alpha') }), listCall({ directory: 'beta' })])
agentCalls('存在しない `missing` とファイルの `file.txt` を `directory` に指定して、プロジェクトの設定の一覧を 1 回ずつ取得する', world => ['missing', 'file.txt'].map(name => listCall({ directory: path.join(pathOf(world, 'session'), name) })))
agentCalls('リポジトリに `invalid` を指定して、プロジェクトの設定の一覧を取得する', () => [listCall({ repo: 'invalid' })])
agentCalls('定義に無い入力 `dir` を指定して、プロジェクトの設定の一覧を取得する', () => [listCall({ dir: '.' })])
agentCalls('作業の状態を表示する', () => [SHOW])
agentCalls('そのリポジトリの絶対パスを `directory` に指定して、作業の状態を表示する', world => [{ name: 'session_show', arguments: { directory: pathOf(world, 'repository') } }])
agentCalls('`repo` を省略して、PR `21` のマージの後の片付けを実行する', world => [{ name: 'session_finish', arguments: { pr_ref: '21', reads: mergedReadsOf(world) } }])
agentCalls('`repo` に `acme\\/demo` を指定して、PR `21` のマージの後の片付けを実行する', world => [{ name: 'session_finish', arguments: { pr_ref: '21', repo: 'acme/demo', reads: mergedReadsOf(world) } }])
agentCalls('Epic を作成するリポジトリの設定を取得する', () => [getCall(AGGREGATION)])
agentCalls('定義に無い項目 `foo` の設定を取得する', () => [getCall({ key: 'foo' })])
agentCalls('プロジェクトの設定の要約を取得する', () => [getCall()])
agentCalls('Epic を作成するリポジトリの設定と、プロジェクトの設定の要約を 1 回ずつ取得する', () => [getCall(AGGREGATION), getCall()])
agentCalls('プロジェクトの設定の一覧と、作業の状態を 1 回ずつ取得する', () => [listCall(), SHOW])
agentCalls('ブランチの名前を指定せずに、Issue のブランチを作成できるかを確認する', () => [{ name: 'branch_check', arguments: { owner: 'acme', repo: 'demo', issue: 7 } }])
agentCalls('公式の MCP の結果の形式でない Issue を `reads` に指定して、Issue のブランチを作成できるかを確認する', () => [{ name: 'branch_check', arguments: { owner: 'acme', repo: 'demo', issue: 7, branch: 'feat/7', base: 'main', reads: { issues: [{ foo: 1 }], blocked_by: [] } } }])
agentCalls('Issue の読み取りの結果を structuredContent の形式と text の形式で指定して、Issue のブランチを `main` から作成できるかを 1 回ずつ確認する', world => [branchCall(world, { base: 'main' }), branchCall(world, { base: 'main' }, { issues: [...issueReadsOf(world).issues].map(([, issue]) => issue) })])
agentCalls('PR に対する操作に `delete` を指定して、内容の誤りを確認する', () => [{ name: 'pr_check', arguments: { method: 'delete', owner: 'acme', repo: 'demo', pullNumber: 21 } }])
agentCalls('Issue のブランチ `feat\\/7` から PR を作成する前に、内容の誤りを確認する', () => [{ name: 'pr_check', arguments: { method: 'create', owner: 'acme', repo: 'demo', title: 'feat: #7 一覧に状態を表示する', head: 'feat/7', base: 'main' } }])
agentCalls('`acme\\/a` と `other\\/b` に使用する GitHub App を作成する', () => [{ name: 'app_create', arguments: { repos: ['acme/a', 'other/b'], owner_type: 'organization' } }])

const BOARD = { project: '1', host: 'ghes.example.com', owner: 'acme', owner_type: 'user' }

agentCalls('プロジェクトをアクティブにする', () => [{ name: 'project_activate', arguments: { ...BOARD, reads: boardReads() } }])
agentCalls('host に `github.com` を指定して、プロジェクトをアクティブにする', () => [{ name: 'project_activate', arguments: { project: 'ghes.example.com_acme_1', host: 'github.com', reads: boardReads() } }])
agentCalls('公式の MCP の結果の形式でないボードの項目を `reads` に指定して、プロジェクトをアクティブにする', () => [{ name: 'project_activate', arguments: { ...BOARD, reads: { project: boardReads()['project'], fields: { foo: 1 } } } }])

When('エージェントが、ボードの項目の読み取りの結果を structuredContent の形式と text の形式で指定して、プロジェクトを 1 回ずつアクティブにする', { timeout: 120_000 }, async function (this: World) {
  const state = stateOf(this)
  // 回ごとに作成し直すので、作成された設定ファイルを読み取ってから削除する
  state.afterCall = () => {
    state.saved.push(readIfExists(createdConfig(this)) ?? '')
    rmSync(path.join(state.project, '.pecot'), { recursive: true, force: true })
  }
  await callTools(this, [STRUCTURED_FIELDS, TEXT_FIELDS].map(fields => ({ name: 'project_activate', arguments: { ...BOARD, reads: boardReads(fields) } })))
})

When(/^エージェントが、`(src|plain)` を `directory` に指定して、プロジェクトの設定の一覧を取得する$/u, { timeout: 120_000 }, async function (this: World, name: string) {
  await callTools(this, [listCall({ directory: pathOf(this, name) })])
})

Given('エージェントが、別の Git リポジトリを `directory` に指定して、プロジェクトの設定の一覧を取得している', { timeout: 120_000 }, async function (this: World) {
  await callTools(this, [listCall({ directory: pathOf(this, 'other') })])
})

When('エージェントが、`alpha` の結果を待たずに、`beta` のプロジェクトの設定の一覧も取得する', { timeout: 120_000 }, async function (this: World) {
  await callToolsAtOnce(this, [listCall({ directory: 'alpha' }), listCall({ directory: 'beta' })])
})

// ワークフローの実行の完了を待つ
When('エージェントが、`report.md` を HTML のページに変換する', { timeout: 25 * 60_000 }, async function (this: World) {
  await callTools(this, [{ name: 'pr_attachment_render', arguments: { files: ['report.md'], destination: 'out' } }], 20 * 60_000)
})

When('Claude Code が、サーバに接続する', async function (this: World) {
  await connect(this)
})

// 呼び出しの前の、リポジトリのファイルとブランチ
const BEFORE = new WeakMap<World, ReturnType<typeof snapshotOf>>()

function repositoryOf(world: World): string {
  const repository = stateOf(world).server?.cwd
  if (repository === undefined) throw new Error('Git リポジトリがありません')
  return repository
}

When('エージェントが、プロジェクトの設定の一覧・Epic を作成するリポジトリの設定・作業の状態を 1 回ずつ取得する', { timeout: 120_000 }, async function (this: World) {
  BEFORE.set(this, snapshotOf(repositoryOf(this)))
  await callTools(this, [listCall(), getCall(AGGREGATION), SHOW])
})

When('エージェントが、Issue の作業を開始する', { timeout: 120_000 }, async function (this: World) {
  BEFORE.set(this, snapshotOf(repositoryOf(this)))
  const sha = git(repositoryOf(this), ['rev-parse', 'origin/main']).trim()
  await callTools(this, [{ name: 'session_start', arguments: { issue_ref: 'acme/demo/7', base: 'main', sha, title: '一覧に状態を表示する' } }])
})

interface Listed {
  readonly name: string
  readonly readOnlyHint: boolean | undefined
  readonly openWorldHint: boolean | undefined
}

// tools/list が返したツール
const LISTED = new WeakMap<World, readonly Listed[]>()

When('Claude Code が、ツールの一覧を取得する', async function (this: World) {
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
function configsOf(files: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([file]) => file.startsWith(`${PROJECTS}/`)))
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

const REPOSITORIES = ['alpha', 'beta']

// alpha と beta は、この順に呼び出している
Then(/^`(alpha|beta)` の一覧に、`([^`]+)` だけが表示される$/u, function (this: World, repository: string, name: string) {
  const result = resultAt(this, REPOSITORIES.indexOf(repository))
  assert.deepEqual(projectNames(result), [name])
})

Then(/^一覧に、`([^`]+)` だけが表示される$/u, function (this: World, name: string) {
  assert.deepEqual(projectNames(resultAt(this)), [name])
})

Then(/^`([^`]+)` の作業の状態が表示される$/u, function (this: World, repository: string) {
  assert.equal(succeeded(this).structuredContent['repository'], repository)
})

Then('どの URL でも、`pecotcraft\\/pecot` の作業の状態が表示される', function (this: World) {
  const { results, variants } = stateOf(this)
  assert.deepEqual(results.map(result => result.structuredContent['repository']), variants.map(() => 'pecotcraft/pecot'))
})

// 失敗の種別。前に「どちらの呼び出しも、」か「どちらの確認も、」がある文は、2 回以上の呼び出しのすべてを比べる
const FAILURES: Readonly<Record<string, string>> = {
  'アクティブなプロジェクトが無いこと': 'no-active-project',
  '入力の誤り': 'invalid-input',
  '対象のリポジトリを決定できないこと': 'session-directory-unresolved',
  'Git リポジトリを判定できないこと': 'git-unresolved',
  '公式の MCP の結果の形式でないこと': 'github-mcp-shape',
  '設定ファイルの形式の誤り': 'config-invalid',
  'リポジトリの設定の不足': 'repo-setting-missing',
  'ワークフローのエラー': 'github-api',
  'GitHub の要求の失敗': 'github-api',
  'ファイルが既にあること': 'already-exists',
}

for (const [reason, kind] of Object.entries(FAILURES)) {
  Then(`${reason}を理由に、失敗する`, function (this: World) {
    assert.deepEqual(failureOf(resultAt(this)), { isError: true, kind })
  })
  for (const subject of ['どちらの呼び出しも', 'どちらの確認も']) {
    Then(`${subject}、${reason}を理由に、失敗する`, function (this: World) {
      const { results } = stateOf(this)
      assert.ok(results.length >= 2)
      assert.deepEqual(results.map(result => failureOf(result)), results.map(() => ({ isError: true, kind })))
    })
  }
}

Then(/^定義に無い入力の名前 `(\w+)` が返される$/u, function (this: World, input: string) {
  assert.equal(detailOf(this), `invalid input: unknown key '${input}'`)
})

// 失敗の理由の、detail の行
function detailLines(world: World): string[] {
  return String(detailOf(world)).split('\n')
}

Then('`report.md` が UTF-8 でないことが、理由として返される', function (this: World) {
  const detail = String(detailOf(this))
  assert.ok(detail.includes('report.md is not UTF-8'), detail)
})

Then('ワークフローの実行の URL が返される', function (this: World) {
  assert.match(String(detailOf(this)), /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+/u)
})

Then('`workflow_install` に `github-ops` を指定して呼び出すように案内される', function (this: World) {
  const detail = String(detailOf(this))
  assert.ok(detail.includes('workflow_install with name: "github-ops"'), detail)
})

Then('どちらの呼び出しでも、誤りのある入力の名前として、`directory` が返される', function (this: World) {
  const prefix = 'invalid input: directory: '
  assert.deepEqual(stateOf(this).results.map(result => String(result.structuredContent['detail']).slice(0, prefix.length)), [prefix, prefix])
})

Then('誤りのある入力の名前として、`method` が返される', function (this: World) {
  assert.match(String(detailOf(this)), /^invalid input: method: [^\n]+$/u)
})

const DETAILS: Readonly<Record<string, string>> = {
  '`key` に指定できる値として、`aggregation_repo` が返される': 'invalid input: key: Invalid input: expected "aggregation_repo"',
  '不足している入力の名前として、`branch` が返される': 'invalid input: branch: Invalid input: expected string, received undefined',
  '`repo` を `owner\\/repo` の形式で指定するように案内される': 'invalid input: repo: invalid owner/repo form: \'invalid\' (expected: \'owner/repo\')',
}

for (const [sentence, detail] of Object.entries(DETAILS)) {
  Then(sentence, function (this: World) {
    assert.equal(detailOf(this), detail)
  })
}

const APP_REASON = 'nothing was created: '

Then('GitHub App を作成しなかったことが返される', function (this: World) {
  assert.ok(String(detailOf(this)).startsWith(APP_REASON), String(detailOf(this)))
})

Then('同じ owner のリポジトリを指定するように案内される', function (this: World) {
  assert.equal(detailOf(this), `${APP_REASON}repos must be one or more repositories in the form owner/repo, all with the same owner (got acme/a, other/b); call app_create again with repositories of the same owner`)
})

Then('設定ファイルに不足している項目として、`owner` と `project` が返される', function (this: World) {
  assert.equal(detailOf(this), `invalid config file: ${pathOf(this, 'config')}: owner: Field required; project: Field required`)
})

// 対象のリポジトリの決定

const UNDECIDED = 'cannot determine the target repository: '

Then('サーバがプラグインのディレクトリで起動したことが、理由として返される', function (this: World) {
  const detail = String(detailOf(this))
  assert.ok(detail.includes(`${UNDECIDED}the server was started in the plugin directory`), detail)
})

Then('対象のリポジトリでサーバを起動するか、`directory` を指定するように案内される', function (this: World) {
  const detail = String(detailOf(this))
  assert.ok(detail.includes('start the server in the target repository, or pass directory to the tool'), detail)
})

Then('`plain` が Git リポジトリの中に無いことが、理由として返される', function (this: World) {
  assert.equal(detailOf(this), `directory ${pathOf(this, 'plain')} is not in a Git repository`)
})

Then('セッションのディレクトリが Git リポジトリの外にあることが、理由として返される', function (this: World) {
  assert.equal(detailLines(this)[0], `${UNDECIDED}the session directory ${pathOf(this, 'session')} is not in a Git repository`)
})

Then('セッションのディレクトリを使用できないことが、理由として返される', function (this: World) {
  assert.equal(detailLines(this)[0], `${UNDECIDED}CLAUDE_PROJECT_DIR is not a usable directory: ${pathOf(this, 'session')}`)
})

function candidatesLine(world: World, candidates: readonly string[]): string {
  return `Git repositories directly under ${pathOf(world, 'session')}: ${candidates.join(', ')}`
}

Then('対象の候補として、`alpha`（`acme\\/alpha`）と `beta`（`acme\\/beta`）が返される', function (this: World) {
  assert.equal(detailLines(this)[1], `  ${candidatesLine(this, REPOSITORIES.map(name => `${pathOf(this, name)} (acme/${name})`))}`)
})

Then('対象の候補として、`alpha` のパスだけが返される', function (this: World) {
  assert.equal(detailLines(this)[1], `  ${candidatesLine(this, [pathOf(this, 'alpha')])}`)
})

Then('対象のリポジトリのパスを `directory` に指定するように案内される', function (this: World) {
  assert.deepEqual(detailLines(this).slice(2), ['  call project_list with directory: <path of the target Git repository>'])
})

Then('対象のリポジトリの絶対パスを `directory` に指定するように案内される', function (this: World) {
  assert.deepEqual(detailLines(this).slice(1), ['  call session_show with directory: <absolute path of the target Git repository>'])
})

Then('instructions に、対象の候補として、`alpha`（`acme\\/alpha`）が記載される', async function (this: World) {
  const client = await connect(this)
  const instructions = client.getInstructions() ?? ''
  const expected = `The session directory ${pathOf(this, 'session')} is not in a Git repository. ${candidatesLine(this, [`${pathOf(this, 'alpha')} (acme/alpha)`])}.`
  assert.ok(instructions.includes(expected), instructions)
})

// マージの後の片付け

Then('作業ツリーが、開発ブランチの `main` に切り替わる', function (this: World) {
  assert.equal(succeeded(this).structuredContent['currentBranch'], 'main')
})

Then('remote の URL からリポジトリを読み取れないため、手元の片付けを省略したと警告される', function (this: World) {
  assert.deepEqual(succeeded(this).structuredContent['warnings'], ['cannot read the repository from the remote URL; skipped local cleanup'])
})

const SHORT_FORM = ['the short form \'N\' needs a base_repo: pass repo: <owner/repo> or use the full form \'owner/repo/N\'', '  could not read the repository from the URL of the Git remote origin']

Then('`repo` を指定するか、PR を `owner\\/repo\\/N` の形式で指定するように案内される', function (this: World) {
  assert.equal(detailLines(this)[0], SHORT_FORM[0])
})

Then('`origin` の URL からリポジトリを読み取れないことが、理由として返される', function (this: World) {
  assert.deepEqual(detailLines(this), SHORT_FORM)
})

// 次の操作の案内

Then('どちらの呼び出しでも、`project_activate` に `project` を指定して呼び出すように案内される', function (this: World) {
  const { results } = stateOf(this)
  const detail = 'no active project\n  call project_activate with project: <PROJECT>'
  assert.deepEqual(results.map(result => [result.structuredContent['detail'], firstText(result)]), [[detail, detail], [detail, detail]])
})

Then('スタックし直しが、コンフリクトで停止する', function (this: World) {
  assert.deepEqual({ ...failureOf(resultAt(this)), outcome: resultAt(this).structuredContent['outcome'] }, { isError: true, kind: 'git-conflict', outcome: 'conflict' })
})

Then('停止までの結果として、ブランチの `feat\\/demo\\/12` と、スタックする先の `feat\\/demo\\/11` が返される', function (this: World) {
  const { branch, base } = resultAt(this).structuredContent
  assert.deepEqual({ branch, base }, { branch: 'feat/demo/12', base: 'feat/demo/11' })
})

Then('コンフリクトを解消して続行するか、スタックし直しを中止するように案内される', function (this: World) {
  assert.deepEqual(detailLines(this), [
    'conflict in upper.txt',
    '  resolve the conflicts and git add the files, then call pr_restack with continue: true',
    '  or go back to the position before the restack: pr_restack with abort: true',
  ])
})

function developBranchHint(world: World): string {
  return `develop_branch is not set for acme/demo: add "develop_branch" to the entry of acme/demo in repositories of ${pathOf(world, 'config')}`
}

// 確認のツールは problems で、ほかの失敗は detail で案内する
Then('設定ファイルの `acme\\/demo` の項目に、`develop_branch` を追加するように案内される', function (this: World) {
  if (resultAt(this).isError === true) {
    assert.equal(detailOf(this), developBranchHint(this))
    return
  }
  assertProblems(this, [{ field: 'base', code: 'required' }])
  assert.ok(problemsOf(this)[0]?.message.includes(developBranchHint(this)), JSON.stringify(problemsOf(this)))
})

Then('base を指定する方法も案内される', function (this: World) {
  assertProblems(this, [{ message: `${developBranchHint(this)}, or give base` }])
})

Then('前提の Issue の上にスタックできるかを判定できないことが返される', function (this: World) {
  assertProblems(this, [{ message: `whether the branch can stack on its prerequisites is not decided: ${developBranchHint(this)}` }])
})

// 結果の形

Then(/^最初の text に、`([^`]+)` が表示される$/u, function (this: World, text: string) {
  assert.equal(firstText(succeeded(this)), text)
})

Then(/^結果の項目として、`key` (と `value`|だけ)が返される$/u, function (this: World, items: string) {
  const { structuredContent } = succeeded(this)
  assert.equal(structuredContent['key'], 'aggregation_repo')
  assert.equal(structuredContent['value'], items === 'だけ' ? undefined : 'acme/roadmap')
})

Then('一覧の最初の text に、見出し `=== Projects ===` が表示される', function (this: World) {
  const result = resultAt(this, 0)
  assert.notEqual(result.isError, true)
  assert.equal(firstText(result), '=== Projects ===')
})

Then(/^結果の項目として、(\d) 件のプロジェクトの設定が返される$/u, function (this: World, count: string) {
  assert.deepEqual(projectNames(resultAt(this, 0)), ['ghes.example.com_acme_board_acme', 'ghes.example.com_acme_other_acme'].slice(0, Number(count)))
})

Then('作業の状態の最初の text に、見出し `# Session status` が表示される', function (this: World) {
  assert.equal(firstText(resultAt(this, 1)), '# Session status')
})

Then('最後の text に、structuredContent と同じ内容が返される', function (this: World) {
  const result = resultAt(this)
  assert.deepEqual(lastJson(result), result.structuredContent)
})

Then('2 回の結果が一致する', function (this: World) {
  assert.deepEqual(resultAt(this, 1).structuredContent, resultAt(this, 0).structuredContent)
})

Then(/^形式に合わない項目として、`(reads\.issues\[0\])` が返される$/u, function (this: World, item: string) {
  assert.equal(detailLines(this)[0], `the result of issue_read in ${item} is not in the shape of the official GitHub MCP server`)
})

Then('確認の結果が返されない', function (this: World) {
  assert.equal(Object.hasOwn(resultAt(this).structuredContent, 'problems'), false)
})

// 警告

Then('設定ファイルの host の `ghes.example.com` を使用すると警告される', function (this: World) {
  assert.deepEqual(resultAt(this).structuredContent['warnings'], ['host: "github.com" differs from the config file host (ghes.example.com)\n  using the config file host'])
})

Then('作業の状態に、base のブランチが表示されない', function (this: World) {
  assert.equal(Object.hasOwn(succeeded(this).structuredContent, 'baseBranch'), false)
})

// 1 件だけの警告の行
function warningLines(world: World): string[] {
  const [warning, ...rest] = STRINGS.parse(resultAt(world).structuredContent['warnings'])
  assert.deepEqual(rest, [])
  return warning?.split('\n') ?? []
}

Then('警告の 1 行目に、`origin\\/main` の不足が表示される', function (this: World) {
  assert.equal(warningLines(this)[0], 'baseBranch is not decided: branch origin/main does not exist')
})

Then('警告の 2 行目に、空白 2 つの字下げの後に、remote のブランチを確認する方法が表示される', function (this: World) {
  assert.deepEqual(warningLines(this).slice(1), ['  check the remote branches with: git branch -r'])
})

// プロジェクトの設定ファイル

function createdConfig(world: World): string {
  return path.join(stateOf(world).project, PROJECTS, 'ghes.example.com_acme_1.json')
}

Then('使用中の設定ファイルの絶対パスが返される', function (this: World) {
  assert.equal(succeeded(this).structuredContent['configPath'], pathOf(this, 'config'))
})

Then('設定ファイルが作成される', function (this: World) {
  assert.equal(succeeded(this).structuredContent['change'], 'create')
  assert.notEqual(readIfExists(createdConfig(this)), undefined)
})

Then('作成された設定ファイルの絶対パスが返される', function (this: World) {
  assert.equal(succeeded(this).structuredContent['configPath'], createdConfig(this))
})

Then('設定ファイルが更新される', function (this: World) {
  assert.equal(firstText(succeeded(this)), `updated: config file ${pathOf(this, 'config')}`)
})

Then('2 回とも、同じ内容の設定ファイルが作成される', function (this: World) {
  const [first, second] = stateOf(this).saved
  assert.ok(first !== undefined && first !== '')
  assert.equal(second, first)
})

Then('プロジェクトの設定ファイルが作成されない', function (this: World) {
  const directory = path.join(stateOf(this).project, PROJECTS)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリの下
  assert.equal(existsSync(directory), false)
})

Then('Issue の作業が開始される', function (this: World) {
  succeeded(this)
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

Then(/^(.+) の openWorldHint が、false にならない$/u, function (this: World, names: string) {
  assert.deepEqual(openWorldOf(this, names).filter(([, hint]) => hint === false), [])
})

Then(/^(.+) の openWorldHint が false になる$/u, function (this: World, names: string) {
  assert.deepEqual(openWorldOf(this, names).filter(([, hint]) => hint !== false), [])
})

// リポジトリの変化

Then('リポジトリのファイルが、`.pecot` の下も含めて、変化しない', function (this: World) {
  for (const result of stateOf(this).results) assert.notEqual(result.isError, true, JSON.stringify(result))
  assert.deepEqual(snapshotOf(repositoryOf(this)).files, BEFORE.get(this)?.files)
})

Then('リポジトリのブランチが、変化しない', function (this: World) {
  assert.equal(snapshotOf(repositoryOf(this)).branches, BEFORE.get(this)?.branches)
})

Then('プロジェクトの設定ファイルが、変化しない', function (this: World) {
  const before = configsOf(BEFORE.get(this)?.files ?? {})
  assert.notDeepEqual(before, {})
  const { files } = snapshotOf(repositoryOf(this))
  assert.deepEqual(configsOf(files), before)
})
