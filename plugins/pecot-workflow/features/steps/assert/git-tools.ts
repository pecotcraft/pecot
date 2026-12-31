import assert from 'node:assert/strict'
import { mkdirSync, renameSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { stateOf as commonStateOf } from './common-tools-world.js'
import { doublesOf, hasDoubles } from './doubles.js'
import { BRANCH, callTool, connect, createRepository, git, mergedReads, writeProjectConfig } from './git-tools-sandbox.js'
import type { RepositorySetup, Result } from './git-tools-sandbox.js'
import { cloneOf } from './work-branches.js'

const STRINGS = z.array(z.string())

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

Given('メインの worktree で、マージ済みの PR のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  createWithBranch(this, { branch: BRANCH })
  if (!hasDoubles(this)) return
  const { repositoryDirectory } = sandboxOf(this)
  const { git: double } = doublesOf(this)
  double.respond(repositoryDirectory, { 'rev-parse --abbrev-ref HEAD': { stdout: `${BRANCH}\n`, isOptional: true }, 'checkout main': { stderr: 'Switched to branch \'main\'\n' }, 'pull origin main': PULLED, [DELETE_BRANCH]: { stdout: `Deleted branch ${BRANCH} (was 0123456).\n` } })
})

Given('remote に接続できない', function (this: World) {
  if (!hasDoubles(this)) {
    const bare = path.join((cloneOf(this) ?? sandboxOf(this)).root, 'remotes', 'acme', 'demo.git')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリの remote
    renameSync(bare, `${bare}.moved`)
    return
  }
  const stderr = 'fatal: \'acme/demo.git\' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.\n'
  doublesOf(this).git.respond(sandboxOf(this).repositoryDirectory, { 'pull origin main': { stderr, status: 1 } })
})

Given('別の worktree で、マージ済みの PR のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  const used = path.join(sandboxOf(this).root, 'elsewhere')
  if (!hasDoubles(this)) {
    git(sandboxOf(this), ['worktree', 'add', '-q', used, BRANCH])
    return
  }
  doublesOf(this).git.respond(worktreeOf(this), { [DELETE_BRANCH]: { stderr: `error: cannot delete branch '${BRANCH}' used by worktree at '${used}'\n`, status: 1 } })
})

Given('プロジェクトの設定の開発ブランチが、`main` になっている', function (this: World) {
  writeProjectConfig(sandboxOf(this))
})

// git のテストダブルの worktree
function addDoubleWorktree(world: World, folder: string, branch: string): void {
  const sandbox = createWithBranch(world)
  writeProjectConfig(sandbox)
  const directory = path.join(sandbox.repositoryDirectory, '.claude', 'worktrees', folder)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリの作業リポの下
  mkdirSync(directory, { recursive: true })
  const commonDirectory = path.join(sandbox.repositoryDirectory, '.git')
  doublesOf(world).git.respond(directory, {
    ...repositoryReads(directory, { branch, remotes: { origin: 'git@github.com:acme/demo.git' }, gitDirectory: path.join(commonDirectory, 'worktrees', folder), commonDirectory }),
    [`show-ref --verify --quiet refs/heads/worktree-${folder}`]: { isOptional: true },
    'pull origin main': PULLED,
  })
  stateOf(world).worktree = directory
}

Given(/^`\.claude\/worktrees\/([\w+-]+)` の worktree が、ブランチ `([\w/-]+)` で作成されている$/u, function (this: World, folder: string, branch: string) {
  if (hasDoubles(this)) addDoubleWorktree(this, folder, branch)
  else addClaudeWorktree(this, folder, branch)
})

Given(/^ブランチ `([\w/-]+)` が無い$/u, function (this: World, missing: string) {
  if (git(sandboxOf(this), ['branch', '--list', missing]) !== '') throw new Error(`ブランチ ${missing} がある`)
})

Given('その worktree で、マージ済みの PR のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  git(sandboxOf(this), ['checkout', '-q', BRANCH], worktreeOf(this))
})

Given('`.claude\\/worktrees` の外の worktree で、マージ済みの PR のブランチ `feat\\/demo\\/12` をチェックアウトしている', function (this: World) {
  const sandbox = createWithBranch(this)
  writeProjectConfig(sandbox)
  const directory = path.join(sandbox.root, 'elsewhere', 'demo')
  git(sandbox, ['worktree', 'add', '-q', directory, BRANCH])
  stateOf(this).worktree = directory
})

When('エージェントが、マージの後の片付けを実行する', async function (this: World) {
  const { client } = await connect(this, sandboxOf(this), worktreeOf(this))
  stateOf(this).result = await callTool(this, client, 'session_finish', { pr_ref: 'acme/demo/21', reads: mergedReads() })
})

Then(/^`([\w/-]+)` がチェックアウトされる$/u, function (this: World, branch: string) {
  assert.equal(structuredOf(this)['currentBranch'], branch)
  if (!hasDoubles(this)) assert.equal(currentBranchOf(this), branch)
})

function assertWarning(world: World, prefix: string): void {
  const warnings = STRINGS.parse(structuredOf(world)['warnings'])
  assert.ok(warnings.some(warning => warning.startsWith(prefix)), JSON.stringify(warnings))
}

Then('開発ブランチの pull が失敗したと警告される', function (this: World) {
  assertWarning(this, 'pulling main failed: ')
})

Then('手元のブランチ `feat\\/demo\\/12` の削除が失敗したと警告される', function (this: World) {
  assertWarning(this, `deleting local branch ${BRANCH} failed: `)
})

Then('手元のブランチ `feat\\/demo\\/12` が削除される', function (this: World) {
  assert.equal(hasHeadBranch(this), false)
})

Then('手元のブランチ `feat\\/demo\\/12` が削除されない', function (this: World) {
  assert.deepEqual(structuredOf(this)['deletedBranches'] ?? [], [])
  if (!hasDoubles(this)) assert.equal(hasHeadBranch(this), true)
})

Then('チェックアウトしているブランチが、`feat\\/demo\\/12` から変化しない', function (this: World) {
  assert.deepEqual(['currentBranch' in structuredOf(this), currentBranchOf(this)], [false, BRANCH])
})

const UNDECIDED = 'cannot determine the branch to return to in this worktree; skipped local cleanup\n  switch to the branch you keep in this worktree, pull the develop branch, then delete the merged branch with git branch -D'

Then('戻る先のブランチを判定できないため、片付けを省略したと警告される', function (this: World) {
  assert.deepEqual(structuredOf(this)['warnings'], [UNDECIDED])
})

// github.com のリポジトリの clone。pr_check の呼び出しと確認は、work-branches.ts と同じ step を使う

Given('GitHub.com にある `acme\\/demo` の clone で、開発ブランチが `main` に設定されている', function (this: World) {
  const sandbox = createRepository(this)
  stateOf(this).sandbox = sandbox
  writeProjectConfig(sandbox)
  commonStateOf(this).server = { cwd: sandbox.repositoryDirectory, environment: baseEnvironment(sandbox) }
})

Given(/^clone に、`(https:[^`]+)` を指す remote `(\w+)` がある$/u, function (this: World, url: string, name: string) {
  git(sandboxOf(this), ['remote', 'add', name, url])
})

Given('clone に、`octocat` のリポジトリを指す remote が無い', function (this: World) {
  git(sandboxOf(this), ['remote', 'add', 'local', '/srv/git/x.git'])
  assert.doesNotMatch(git(sandboxOf(this), ['remote', '-v']), /octocat/u)
})

Given('ブランチ `feat\\/demo\\/12` が、どの remote にも push されていない', function (this: World) {
  git(sandboxOf(this), ['branch', BRANCH])
  assert.equal(git(sandboxOf(this), ['for-each-ref', `refs/remotes/*/${BRANCH}`]), '')
})
