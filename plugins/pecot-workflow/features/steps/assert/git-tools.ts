import assert from 'node:assert/strict'
import { mkdirSync, renameSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import path from 'node:path'

import { type DataTable, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { doublesOf, hasDoubles } from './doubles.js'
import { BRANCH, callTool, connect, createRepository, git, mergedReads, writeProjectConfig } from './git-tools-sandbox.js'
import type { RepositorySetup, Result } from './git-tools-sandbox.js'

const STRINGS = z.array(z.string())
const INPUT = z.record(z.string(), z.unknown())
const PROBLEMS = z.array(z.looseObject({ field: z.string(), code: z.string(), message: z.string() }))

const DELETE_BRANCH = `branch -D ${BRANCH}`
const PULLED = { stdout: 'Already up to date.\n', stderr: 'From github.com:acme/demo\n * branch            main       -> FETCH_HEAD\n' }

interface State {
  sandbox: Sandbox | undefined
  worktree: string | undefined
  result: Result | undefined
}

const STATES = new WeakMap<World, State>()

function stateOf(world: World): State {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: State = { sandbox: undefined, worktree: undefined, result: undefined }
  STATES.set(world, created)
  return created
}

function sandboxOf(world: World): Sandbox {
  const { sandbox } = stateOf(world)
  if (sandbox === undefined) throw new Error('作業リポジトリがありません')
  return sandbox
}

function worktreeOf(world: World): string {
  return stateOf(world).worktree ?? sandboxOf(world).repositoryDirectory
}

function createWithBranch(world: World, setup: RepositorySetup = {}): Sandbox {
  const sandbox = createRepository(world, { ...setup, branches: [{ name: BRANCH, commits: [{ message: 'change', files: { 'feature.txt': 'x\n' } }] }] })
  stateOf(world).sandbox = sandbox
  return sandbox
}

function addClaudeWorktree(world: World, folder: string, branch: string): void {
  const sandbox = createWithBranch(world)
  writeProjectConfig(sandbox)
  const directory = path.join(sandbox.repositoryDirectory, '.claude', 'worktrees', folder)
  git(sandbox, ['worktree', 'add', '-q', '-b', branch, directory])
  stateOf(world).worktree = directory
}

function structuredOf(world: World): Record<string, unknown> {
  const { result } = stateOf(world)
  if (result?.structuredContent === undefined || result.isError === true) throw new Error(`ツールの結果がありません: ${JSON.stringify(result)}`)
  return result.structuredContent
}

function currentBranchOf(world: World): string {
  return git(sandboxOf(world), ['rev-parse', '--abbrev-ref', 'HEAD'], worktreeOf(world))
}

// git のテストダブルでは、終了コード 0 で応答する branch -D の記録を、削除とみなす
function hasHeadBranch(world: World): boolean {
  return hasDoubles(world)
    ? doublesOf(world).git.calls().every(call => call.arguments.join(' ') !== DELETE_BRANCH)
    : git(sandboxOf(world), ['branch', '--list', BRANCH]) !== ''
}

// session_finish

Given('メインの worktree で、マージ済みの PR `acme\\/demo#21` のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  createWithBranch(this, { branch: BRANCH })
  if (!hasDoubles(this)) return
  const { repositoryDirectory } = sandboxOf(this)
  const { git: double } = doublesOf(this)
  double.respond(repositoryDirectory, { 'rev-parse --abbrev-ref HEAD': { stdout: `${BRANCH}\n`, isOptional: true }, 'checkout main': { stderr: 'Switched to branch \'main\'\n' }, 'pull origin main': PULLED, [DELETE_BRANCH]: { stdout: `Deleted branch ${BRANCH} (was 0123456).\n` } })
})

Given('remote に接続できない', function (this: World) {
  if (!hasDoubles(this)) {
    const bare = path.join(sandboxOf(this).root, 'remotes', 'acme', 'demo.git')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリの remote
    renameSync(bare, `${bare}.moved`)
    return
  }
  const stderr = 'fatal: \'acme/demo.git\' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n'
  doublesOf(this).git.respond(sandboxOf(this).repositoryDirectory, { 'pull origin main': { stderr, status: 1 } })
})

Given('`.claude\\/worktrees\\/bold-oak` の worktree で、ブランチ `worktree-bold-oak` をチェックアウトしている', function (this: World) {
  if (!hasDoubles(this)) {
    addClaudeWorktree(this, 'bold-oak', 'worktree-bold-oak')
    return
  }
  const sandbox = createWithBranch(this)
  writeProjectConfig(sandbox)
  const directory = path.join(sandbox.repositoryDirectory, '.claude', 'worktrees', 'bold-oak')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリの作業リポの下
  mkdirSync(directory, { recursive: true })
  const commonDirectory = path.join(sandbox.repositoryDirectory, '.git')
  doublesOf(this).git.respond(directory, {
    ...repositoryReads(directory, { branch: 'worktree-bold-oak', remotes: { origin: 'git@github.com:acme/demo.git' }, gitDirectory: path.join(commonDirectory, 'worktrees', 'bold-oak'), commonDirectory }),
    'show-ref --verify --quiet refs/heads/worktree-bold-oak': { isOptional: true },
    'pull origin main': PULLED,
  })
  stateOf(this).worktree = directory
})

Given('別の worktree で、マージ済みの PR `acme\\/demo#21` のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  const used = path.join(sandboxOf(this).root, 'elsewhere')
  if (!hasDoubles(this)) {
    git(sandboxOf(this), ['worktree', 'add', '-q', used, BRANCH])
    return
  }
  doublesOf(this).git.respond(worktreeOf(this), { [DELETE_BRANCH]: { stderr: `error: cannot delete branch '${BRANCH}' used by worktree at '${used}'\n`, status: 1 } })
})

Given('プロジェクトの設定の開発ブランチが `main` になっている', function (this: World) {
  writeProjectConfig(sandboxOf(this))
})

Given(/^`\.claude\/worktrees\/([\w+-]+)` の worktree がブランチ `([\w/-]+)` で作成されている$/u, function (this: World, folder: string, branch: string) {
  addClaudeWorktree(this, folder, branch)
})

Given(/^`\.claude\/worktrees\/([\w+-]+)` の worktree がブランチ `([\w/-]+)` で作成されていて、ブランチ `([\w/-]+)` が無い$/u, function (this: World, folder: string, branch: string, missing: string) {
  addClaudeWorktree(this, folder, branch)
  if (git(sandboxOf(this), ['branch', '--list', missing]) !== '') throw new Error(`ブランチ ${missing} がある`)
})

Given('その worktree で、マージ済みの PR `acme\\/demo#21` のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  git(sandboxOf(this), ['checkout', '-q', BRANCH], worktreeOf(this))
})

Given('`.claude\\/worktrees` の外に、マージ済みの PR `acme\\/demo#21` のブランチ `feat\\/demo\\/12` をチェックアウトした worktree がある', function (this: World) {
  const sandbox = createWithBranch(this)
  writeProjectConfig(sandbox)
  const directory = path.join(sandbox.root, 'elsewhere', 'demo')
  git(sandbox, ['worktree', 'add', '-q', directory, BRANCH])
  stateOf(this).worktree = directory
})

When(/^MCP のクライアントが ?(?:(?:その worktree|`bold-oak`) で )?`session_finish` を、`pr_ref` が `acme\/demo\/21` で、`reads` に PR の読み取りの結果を指定した入力で呼び出す$/u, async function (this: World, input: string) {
  const directory = worktreeOf(this)
  const { client } = await connect(this, sandboxOf(this), directory)
  stateOf(this).result = await callTool(this, client, 'session_finish', { ...INPUT.parse(JSON.parse(input)), reads: mergedReads() })
})

Then(/^結果の currentBranch が `([\w/-]+)` になり、worktree のブランチが `([\w/-]+)` になる$/u, function (this: World, current: string, branch: string) {
  const actual = [structuredOf(this)['currentBranch'], currentBranchOf(this)]
  if (!isDeepStrictEqual(actual, [current, branch])) throw new Error(`currentBranch と worktree のブランチが違う: ${JSON.stringify(actual)}`)
})

Then(/^worktree のブランチが `([\w/-]+)` になる$/u, function (this: World, expected: string) {
  const actual = currentBranchOf(this)
  if (actual !== expected) throw new Error(`worktree のブランチが ${expected} でない: ${actual}`)
})

Then(/^結果の currentBranch が `([\w/-]+)` になる$/u, function (this: World, expected: string) {
  assert.equal(structuredOf(this)['currentBranch'], expected)
})

Then('結果の deletedBranches が空になる', function (this: World) {
  assert.deepEqual(structuredOf(this)['deletedBranches'], [])
})

Then(/^warnings に、`([^`]+)` で始まる文がある$/u, function (this: World, prefix: string) {
  const warnings = STRINGS.parse(structuredOf(this)['warnings'])
  assert.ok(warnings.some(warning => warning.startsWith(prefix)), JSON.stringify(warnings))
})

Then('ローカルのブランチ `feat\\/demo\\/12` が削除される', function (this: World) {
  if (hasHeadBranch(this)) throw new Error(`${BRANCH} が残っている`)
})

Then('結果に currentBranch が無く、worktree のブランチが `feat\\/demo\\/12` のままになる', function (this: World) {
  const actual = ['currentBranch' in structuredOf(this), currentBranchOf(this)]
  if (!isDeepStrictEqual(actual, [false, BRANCH])) throw new Error(`currentBranch があるか、ブランチが違う: ${JSON.stringify(actual)}`)
})

Then('ローカルのブランチ `feat\\/demo\\/12` が削除されない', function (this: World) {
  if (!hasHeadBranch(this)) throw new Error(`${BRANCH} が削除された`)
})

Then('warnings が次の 2 行の文 1 件になる', function (this: World, expected: string) {
  const actual = structuredOf(this)['warnings']
  if (!isDeepStrictEqual(actual, [expected])) throw new Error(`warnings が違う: ${JSON.stringify(actual)}`)
})

// pr_check

Given('`acme\\/demo` を含むプロジェクトの設定があり、host が `github.com` になっている', function (this: World) {
  const sandbox = createRepository(this)
  stateOf(this).sandbox = sandbox
  writeProjectConfig(sandbox)
})

Given('Git リポジトリに、次の remote がある', function (this: World, table: DataTable) {
  // origin は sandbox の作成のときに追加してある
  for (const { 名前: name, URL: url } of table.hashes()) {
    if (name !== undefined && url !== undefined && name !== 'origin') git(sandboxOf(this), ['remote', 'add', name, url])
  }
})

Given('ローカルのブランチ `feat\\/demo\\/12` があり、どの remote にも push されていない', function (this: World) {
  git(sandboxOf(this), ['branch', BRANCH])
  const pushed = git(sandboxOf(this), ['for-each-ref', `refs/remotes/*/${BRANCH}`])
  if (pushed !== '') throw new Error(`push されている: ${pushed}`)
})

Given('ローカルのブランチ `feat\\/demo\\/12` がある', function (this: World) {
  git(sandboxOf(this), ['branch', BRANCH])
})

When('MCP のクライアントが、`head` が `octocat:feat\\/demo\\/12` の次の入力で `pr_check` を呼び出す', async function (this: World, input: string) {
  const sandbox = sandboxOf(this)
  const { client } = await connect(this, sandbox, sandbox.repositoryDirectory)
  stateOf(this).result = await callTool(this, client, 'pr_check', INPUT.parse(JSON.parse(input)))
})

function problemsOf(world: World): z.infer<typeof PROBLEMS> {
  return PROBLEMS.parse(structuredOf(world)['problems'])
}

Then('problems が、field が `head`、code が `unpushed-commits` の 1 件になる', function (this: World) {
  const actual = problemsOf(this).map(problem => [problem.field, problem.code])
  if (!isDeepStrictEqual(actual, [['head', 'unpushed-commits']])) throw new Error(`problems が違う: ${JSON.stringify(problemsOf(this))}`)
})

Then(/^(?:その|problems の) ?message が次の文になる$/u, function (this: World, expected: string) {
  const actual = problemsOf(this).map(problem => problem.message)
  if (!isDeepStrictEqual(actual, [expected])) throw new Error(`message が違う: ${JSON.stringify(actual)}`)
})
