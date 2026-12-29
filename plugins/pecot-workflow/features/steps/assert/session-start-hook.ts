/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリとフックの中 */
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { doublesOf } from './doubles.js'
import { assertExists, directoryAt, git, ignoreFileOf, isIgnored, localHead, pecotDirectory, placeOf, pushCommitToRemote, remoteOf, repositoryIn, repositoryOf, runHook, sessionRepository, stateOf, writeAt, writeHooksConfig } from './hook-world.js'

const HOOK_OUTPUT = z.looseObject({ hookSpecificOutput: z.looseObject({ additionalContext: z.string() }) })
const SYMLINK_NOTE = '（別のディレクトリへのシンボリックリンク）'
const SYNCED = 'synced the branch with the remote'

Given('`CLAUDE_PROJECT_DIR` がセッションのリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(state, 'セッションのリポジトリ')
})

Given(/^別のリポジトリの下に、ディレクトリ `a\/b` がある$/u, function (this: World) {
  const state = stateOf(this)
  mkdirSync(path.join(repositoryOf(state, '別のリポジトリ'), 'a', 'b'), { recursive: true })
})

Given(/^どちらのリポジトリのルートにも `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  const state = stateOf(this)
  pecotDirectory(placeOf(state, 'セッションのリポジトリ'))
  pecotDirectory(placeOf(state, '別のリポジトリ'))
})

Given('`CLAUDE_PROJECT_DIR` がセッションのリポジトリのサブディレクトリを指している', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = path.join(repositoryOf(state, 'セッションのリポジトリ'), 'sub')
  mkdirSync(state.projectDirectory)
})

Given(/^セッションのリポジトリのルートに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  pecotDirectory(placeOf(stateOf(this), 'セッションのリポジトリ'))
})

Given('フックの環境に `CLAUDE_PROJECT_DIR` が設定されていない', function (this: World) {
  stateOf(this).projectDirectory = undefined
})

Given(/^リポジトリのルートに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  pecotDirectory(repositoryOf(stateOf(this)))
})

Given('入力の cwd とカレントディレクトリが Git リポジトリの外にあり、どちらにも `.pecot` のディレクトリがある', function (this: World) {
  const state = stateOf(this)
  const input = directoryAt(state, 'input-cwd')
  state.processDirectory = directoryAt(state, 'process-cwd')
  pecotDirectory(input)
  pecotDirectory(state.processDirectory)
  state.places.set('入力の cwd', input)
})

Given('入力の cwd・`CLAUDE_PROJECT_DIR`・カレントディレクトリが、Git リポジトリの外にある', function (this: World) {
  const state = stateOf(this)
  state.places.set('入力の cwd', directoryAt(state, 'input-cwd'))
  state.projectDirectory = directoryAt(state, 'project-directory')
  state.processDirectory = directoryAt(state, 'process-cwd')
})

Given('`CLAUDE_PROJECT_DIR` のディレクトリの直下に、Git リポジトリが無く、`.pecot` のディレクトリがある', function (this: World) {
  const { projectDirectory } = stateOf(this)
  if (projectDirectory === undefined) throw new Error('CLAUDE_PROJECT_DIR が設定されていない')
  pecotDirectory(projectDirectory)
})

Given('環境変数 `GIT_DIR` と `GIT_WORK_TREE` が別のリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  const other = repositoryOf(state, '別のリポジトリ')
  state.environment = { GIT_DIR: path.join(other, '.git'), GIT_WORK_TREE: other }
})

Given(/^入力の cwd のリポジトリと別のリポジトリのルートに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  const state = stateOf(this)
  pecotDirectory(repositoryOf(state, '入力の cwd のリポジトリ'))
  pecotDirectory(placeOf(state, '別のリポジトリ'))
})

Given('リポジトリの hooks の設定で、`git-sync` が true に設定されている', function (this: World) {
  writeHooksConfig(sessionRepository(stateOf(this)), JSON.stringify({ 'git-sync': true }))
})

Given('リポジトリに、hooks の設定ファイルが無い', function (this: World) {
  sessionRepository(stateOf(this))
})

Given(/^(?:リポジトリのブランチ `main` に未コミットの変更が無く、)?remote の `main` に新しいコミットがある$/u, function (this: World) {
  const state = stateOf(this)
  sessionRepository(state)
  pushCommitToRemote(state)
})

Given('remote の `main` に新しいコミットがあり、git が追跡しているファイルに未コミットの変更がある', function (this: World) {
  const state = stateOf(this)
  sessionRepository(state)
  pushCommitToRemote(state)
  writeAt(path.join(placeOf(state, 'リポジトリ'), 'tracked.txt'), 'uncommitted\n')
})

Given('remote の `main` に新しいコミットがあり、git が追跡しているファイルに、ステージした変更だけがある', function (this: World) {
  const state = stateOf(this)
  const repository = sessionRepository(state)
  pushCommitToRemote(state)
  writeAt(path.join(repository, 'tracked.txt'), 'staged\n')
  git(state, repository, 'add', 'tracked.txt')
})

Given(/^ブランチ `([\w/-]+)` をチェックアウトしていて、未コミットの変更が無い$/u, function (this: World, branch: string) {
  const repository = sessionRepository(stateOf(this))
  doublesOf(this).git.respond(repository, {
    'branch --show-current': { stdout: `${branch}\n` },
    'diff --quiet': {},
    'diff --staged --quiet': {},
    'pull': { stdout: 'Already up to date.\n' },
  })
})

Given('ステージした変更があり、ステージしていない変更は無い', function (this: World) {
  const repository = sessionRepository(stateOf(this))
  doublesOf(this).git.respond(repository, { 'diff --quiet': {}, 'diff --staged --quiet': { status: 1 } })
})

Given('`origin` の URL が存在しないリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  const missing = path.join(state.root, 'no-such-remote.git')
  git(state, sessionRepository(state), 'remote', 'set-url', 'origin', missing)
  state.places.set('存在しないリポジトリ', missing)
})

Given(/^Git リポジトリに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(state)
  pecotDirectory(state.projectDirectory)
})

Given('Git リポジトリに、`.pecot` のディレクトリが無い', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(state)
})

Given(/^Git リポジトリに、内容が `state\/` と `\/\.gitignore` の 2 行の、git が追跡していない `\.pecot\/\.gitignore` がある$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(state)
  writeAt(ignoreFileOf(state.projectDirectory), 'state/\n/.gitignore\n')
})

Given(/^Git リポジトリに、内容が `stale` の 1 行で、git が追跡している `\.pecot\/\.gitignore` がある$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(state)
  writeAt(ignoreFileOf(state.projectDirectory), 'stale\n')
  if (state.doubles !== undefined) {
    state.doubles.git.respond(state.projectDirectory, { 'ls-files --error-unmatch -- .pecot/.gitignore': { stdout: '.pecot/.gitignore\n' } })
    return
  }
  git(state, state.projectDirectory, 'add', '--force', '.pecot/.gitignore')
  git(state, state.projectDirectory, 'commit', '--quiet', '-m', 'track')
})

When(/^Claude Code が(.*)SessionStart のフックを起動する$/u, function (this: World, condition: string, payload: string) {
  const state = stateOf(this)
  if (condition.startsWith('リポジトリのサブディレクトリをカレントディレクトリにして')) {
    state.processDirectory = path.join(placeOf(state, 'リポジトリ'), 'sub')
    mkdirSync(state.processDirectory)
  }
  state.places.set('Git リポジトリの外のディレクトリ', directoryAt(state, 'outside'))
  state.places.set('削除済みのディレクトリ', path.join(state.root, 'removed'))
  runHook(this, 'session-start.sh', payload)
})

Then(/^(別のリポジトリのルート|セッションのリポジトリのルート|リポジトリのルート|入力の cwd のリポジトリ)に `\.pecot\/\.gitignore` が作成される$/u, function (this: World, place: string) {
  const state = stateOf(this)
  const directory = placeOf(state, place.replace(/のルート$/u, ''))
  assertExists(ignoreFileOf(directory), true)
})

Then(/^`CLAUDE_PROJECT_DIR` のディレクトリに `\.pecot\/\.gitignore` が作成されない$/u, function (this: World) {
  const { projectDirectory } = stateOf(this)
  if (projectDirectory === undefined) throw new Error('CLAUDE_PROJECT_DIR が設定されていない')
  assertExists(ignoreFileOf(projectDirectory), false)
})

Then(/^(セッションのリポジトリ|別のリポジトリ)には `\.pecot\/\.gitignore` が作成されない$/u, function (this: World, place: string) {
  const directory = placeOf(stateOf(this), place)
  assertExists(ignoreFileOf(directory), false)
})

Then('フックが終了コード {int} で終了する', function (this: World, expected: number) {
  const { status } = stateOf(this)
  if (status !== expected) throw new Error(`終了コード: ${String(status)}`)
})

Then(/^どちらのディレクトリにも `\.pecot\/\.gitignore` が作成されない$/u, function (this: World) {
  const state = stateOf(this)
  const created = [placeOf(state, '入力の cwd'), state.processDirectory].map(directory => ignoreFileOf(directory)).filter(file => existsSync(file))
  if (created.length > 0) throw new Error(`作成された: ${created.join(', ')}`)
})

Then('ローカルの `main` の先頭が remote の `main` の先頭のコミットになる', function (this: World) {
  const state = stateOf(this)
  const remote = git(state, remoteOf(state), 'rev-parse', 'main')
  const local = localHead(state)
  if (local !== remote) throw new Error(`ローカルの main が ${local}、remote の main が ${remote}`)
})

Then(/^フックの出力の additionalContext が `synced the branch with the remote \(branch: ([\w/-]+)\)` を含む$/u, function (this: World, branch: string) {
  const { additionalContext } = HOOK_OUTPUT.parse(JSON.parse(stateOf(this).stdout)).hookSpecificOutput
  if (!additionalContext.includes(`${SYNCED} (branch: ${branch})`)) throw new Error(`additionalContext: ${additionalContext}`)
})

function pullCount(world: World): number {
  return doublesOf(world).git.calls().filter(call => call.arguments[0] === 'pull').length
}

Then('`git pull` が 1 回実行される', function (this: World) {
  const count = pullCount(this)
  if (count !== 1) throw new Error(`git pull の回数: ${String(count)}`)
})

Then('`git pull` が実行されない', function (this: World) {
  const count = pullCount(this)
  if (count !== 0) throw new Error(`git pull の回数: ${String(count)}`)
})

Then('ローカルの `main` の先頭のコミットが変化しない', function (this: World) {
  const state = stateOf(this)
  const local = localHead(state)
  const before = state.headsBefore.get('リポジトリ')
  if (local !== before) throw new Error(`ローカルの main が ${String(before)} から ${local} に変化した`)
})

Then('フックの出力が `synced the branch with the remote` を含まない', function (this: World) {
  const { stdout } = stateOf(this)
  if (stdout.includes(SYNCED)) throw new Error(`出力: ${stdout}`)
})

Then('フックが git の失敗の理由を標準エラーに出力し、終了コード {int} で終了する', function (this: World, expected: number) {
  const state = stateOf(this)
  const missing = placeOf(state, '存在しないリポジトリ')
  if (state.status !== expected || !state.stderr.includes('fatal:') || !state.stderr.includes(missing)) throw new Error(`終了コード ${String(state.status)}、標準エラー: ${state.stderr}`)
})

Then(/^`\.pecot\/\.gitignore` が作成される$/u, function (this: World) {
  assertExists(ignoreFileOf(repositoryIn(this)), true)
})

Then(/^`\.pecot\/config\/projects\/x\.json` は、git が無視しない$/u, function (this: World) {
  const state = stateOf(this)
  const repository = placeOf(state, 'リポジトリ')
  writeAt(path.join(repository, '.pecot', 'config', 'projects', 'x.json'), '{}\n')
  if (isIgnored(state, repository, '.pecot/config/projects/x.json')) throw new Error('.pecot/config/projects/x.json が無視される')
})

Then('`.pecot` の下の次のパスは、git が無視する', function (this: World, paths: string) {
  const state = stateOf(this)
  const repository = placeOf(state, 'リポジトリ')
  const kept: string[] = []
  for (const line of paths.split('\n')) {
    const relative = line.replace(SYMLINK_NOTE, '')
    const target = path.join(repository, '.pecot', relative)
    if (relative !== line) symlinkSync(directoryAt(state, 'shared-work'), target)
    else if (!existsSync(target)) writeAt(target, 'x\n')
    if (!isIgnored(state, repository, `.pecot/${relative}`)) kept.push(relative)
  }
  if (kept.length > 0) throw new Error(`無視されないパス: ${kept.join(', ')}`)
})

Then(/^リポジトリに `\.pecot` のディレクトリが作成されない$/u, function (this: World) {
  assertExists(path.join(repositoryIn(this), '.pecot'), false)
})

Then(/^`\.pecot\/\.gitignore` に `state\/` と `\/\.gitignore` の行が無く、`!\/config\/` の行がある$/u, function (this: World) {
  const lines = readFileSync(ignoreFileOf(repositoryIn(this)), 'utf8').split('\n')
  if (lines.includes('state/') || lines.includes('/.gitignore') || !lines.includes('!/config/')) throw new Error(`内容:\n${lines.join('\n')}`)
})

Then(/^`\.pecot\/\.gitignore` の内容が `stale` の 1 行のままになる$/u, function (this: World) {
  const content = readFileSync(ignoreFileOf(repositoryIn(this)), 'utf8')
  if (content !== 'stale\n') throw new Error(`内容:\n${content}`)
})

Then('`git status` が変更を表示しない', function (this: World) {
  const state = stateOf(this)
  const status = git(state, placeOf(state, 'リポジトリ'), 'status', '--porcelain')
  if (status !== '') throw new Error(`git status:\n${status}`)
})
