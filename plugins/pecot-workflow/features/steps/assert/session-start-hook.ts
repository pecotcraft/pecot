/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と step の状態は書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリとフックの中 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'

import { doublesOf, hasDoubles } from './doubles.js'

const PLUGIN = path.resolve(import.meta.dirname, '../../..')
const SESSION_START_HOOK = path.join(PLUGIN, 'hooks/session-start.sh')
const HOOK_OUTPUT = z.looseObject({ hookSpecificOutput: z.looseObject({ additionalContext: z.string() }) })
const INHERITED = /^(?:GIT_|CLAUDE_|PECOT_|PLUGIN_|XDG_CONFIG_HOME$)/u
const SYMLINK_NOTE = '（別のディレクトリへのシンボリックリンク）'
const SYNCED = 'synced the branch with the remote'

interface SessionStartState {
  root: string
  // doc string の <名前> が指すディレクトリ
  places: Map<string, string>
  projectDirectory: string | undefined
  processDirectory: string
  environment: Record<string, string>
  status: number | undefined
  stdout: string
  stderr: string
  headBefore: string
}

const STATES = new WeakMap<World, SessionStartState>()

function stateOf(world: World): SessionStartState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const prefix = path.join(tmpdir(), 'session-start-')
  const root = realpathSync(mkdtempSync(prefix))
  mkdirSync(path.join(root, 'home'))
  const created: SessionStartState = { root, places: new Map(), projectDirectory: undefined, processDirectory: root, environment: {}, status: undefined, stdout: '', stderr: '', headBefore: '' }
  STATES.set(world, created)
  return created
}

// 手元の git の設定とセッションの環境変数を、フックと準備の git に引き継がない
function environmentOf(state: SessionStartState): NodeJS.ProcessEnv {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !INHERITED.test(name)))
  return {
    ...inherited,
    HOME: path.join(state.root, 'home'),
    TMPDIR: state.root,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'pecot',
    GIT_AUTHOR_EMAIL: 'pecot@example.com',
    GIT_COMMITTER_NAME: 'pecot',
    GIT_COMMITTER_EMAIL: 'pecot@example.com',
  }
}

function git(state: SessionStartState, directory: string, ...arguments_: string[]): string {
  const result = spawnSync('git', ['-C', directory, ...arguments_], { env: environmentOf(state), encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${arguments_.join(' ')} が失敗した: ${result.stderr}`)
  return result.stdout.trim()
}

function directoryAt(state: SessionStartState, ...segments: string[]): string {
  const directory = path.join(state.root, ...segments)
  mkdirSync(directory, { recursive: true })
  return directory
}

function writeAt(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function placeOf(state: SessionStartState, name: string): string {
  const found = state.places.get(name)
  if (found === undefined) throw new Error(`Given で用意していないディレクトリ: <${name}>`)
  return found
}

// 名前のリポジトリを、無ければ 1 件目のコミットを持つ main で作る
function repositoryOf(world: World, name = 'リポジトリ'): string {
  const state = stateOf(world)
  const found = state.places.get(name)
  if (found !== undefined) return found
  const repository = directoryAt(state, `repository-${String(state.places.size + 1)}`)
  if (hasDoubles(world)) {
    mkdirSync(path.join(repository, '.git'))
    doublesOf(world).git.respond(repository, repositoryReads(repository, { remotes: { origin: 'git@github.com:acme/demo.git' } }))
    state.places.set(name, repository)
    return repository
  }
  git(state, repository, 'init', '--quiet', '--initial-branch=main')
  writeAt(path.join(repository, 'tracked.txt'), 'first\n')
  git(state, repository, 'add', 'tracked.txt')
  git(state, repository, 'commit', '--quiet', '-m', 'first')
  state.places.set(name, repository)
  return repository
}

function pecotDirectory(repository: string): string {
  const directory = path.join(repository, '.pecot')
  mkdirSync(directory, { recursive: true })
  return directory
}

function ignoreFileOf(directory: string): string {
  return path.join(directory, '.pecot', '.gitignore')
}

// Claude Code がセッションを開くリポジトリ。origin は bare のリポジトリにして、main の上流にする
function sessionRepository(world: World): string {
  const state = stateOf(world)
  if (state.places.has('remote')) return placeOf(state, 'リポジトリ')
  const repository = repositoryOf(world)
  if (hasDoubles(world)) {
    state.projectDirectory = repository
    return repository
  }
  const remote = path.join(state.root, 'remote.git')
  git(state, state.root, 'clone', '--quiet', '--bare', repository, remote)
  git(state, repository, 'remote', 'add', 'origin', remote)
  git(state, repository, 'fetch', '--quiet', 'origin')
  git(state, repository, 'branch', '--quiet', '--set-upstream-to=origin/main', 'main')
  state.places.set('remote', remote)
  state.projectDirectory = repository
  return repository
}

function pushCommitToRemote(world: World): void {
  const state = stateOf(world)
  sessionRepository(world)
  const other = path.join(state.root, 'pusher')
  git(state, state.root, 'clone', '--quiet', placeOf(state, 'remote'), other)
  writeAt(path.join(other, 'remote.txt'), 'second\n')
  git(state, other, 'add', 'remote.txt')
  git(state, other, 'commit', '--quiet', '-m', 'second')
  git(state, other, 'push', '--quiet', 'origin', 'main')
}

function localHead(state: SessionStartState): string {
  return git(state, placeOf(state, 'リポジトリ'), 'rev-parse', 'main')
}

function repositoryIn(world: World): string {
  return placeOf(stateOf(world), 'リポジトリ')
}

function isIgnored(state: SessionStartState, repository: string, file: string): boolean {
  const result = spawnSync('git', ['-C', repository, 'check-ignore', '--quiet', file], { env: environmentOf(state), encoding: 'utf8' })
  if (result.status !== 0 && result.status !== 1) throw new Error(`git check-ignore が失敗した: ${result.stderr}`)
  return result.status === 0
}

function assertExists(file: string, isExpected: boolean): void {
  if (existsSync(file) !== isExpected) throw new Error(`${file} が${isExpected ? '作成されていない' : '作成された'}`)
}

Given('`CLAUDE_PROJECT_DIR` がセッションのリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(this, 'セッションのリポジトリ')
})

Given(/^別のリポジトリの下に、ディレクトリ `a\/b` がある$/u, function (this: World) {
  mkdirSync(path.join(repositoryOf(this, '別のリポジトリ'), 'a', 'b'), { recursive: true })
})

Given(/^どちらのリポジトリのルートにも `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  const state = stateOf(this)
  pecotDirectory(placeOf(state, 'セッションのリポジトリ'))
  pecotDirectory(placeOf(state, '別のリポジトリ'))
})

Given('`CLAUDE_PROJECT_DIR` がセッションのリポジトリのサブディレクトリを指している', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = path.join(repositoryOf(this, 'セッションのリポジトリ'), 'sub')
  mkdirSync(state.projectDirectory)
})

Given(/^セッションのリポジトリのルートに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  pecotDirectory(placeOf(stateOf(this), 'セッションのリポジトリ'))
})

Given('フックの環境に `CLAUDE_PROJECT_DIR` が設定されていない', function (this: World) {
  stateOf(this).projectDirectory = undefined
})

Given(/^リポジトリのルートに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  pecotDirectory(repositoryOf(this))
})

Given('入力の cwd とカレントディレクトリが Git リポジトリの外にあり、どちらにも `.pecot` のディレクトリがある', function (this: World) {
  const state = stateOf(this)
  const input = directoryAt(state, 'input-cwd')
  state.processDirectory = directoryAt(state, 'process-cwd')
  pecotDirectory(input)
  pecotDirectory(state.processDirectory)
  state.places.set('入力の cwd', input)
})

Given('入力の cwd とカレントディレクトリが Git リポジトリの外にある', function (this: World) {
  const state = stateOf(this)
  state.places.set('入力の cwd', directoryAt(state, 'input-cwd'))
  state.processDirectory = directoryAt(state, 'process-cwd')
})

Given('`CLAUDE_PROJECT_DIR` が Git リポジトリでなく、`.pecot` のディレクトリのあるディレクトリを指している', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = directoryAt(state, 'project-directory')
  pecotDirectory(state.projectDirectory)
})

Given('環境変数 `GIT_DIR` と `GIT_WORK_TREE` が別のリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  const other = repositoryOf(this, '別のリポジトリ')
  state.environment = { GIT_DIR: path.join(other, '.git'), GIT_WORK_TREE: other }
})

Given(/^入力の cwd のリポジトリと別のリポジトリのルートに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  const state = stateOf(this)
  pecotDirectory(repositoryOf(this, '入力の cwd のリポジトリ'))
  pecotDirectory(placeOf(state, '別のリポジトリ'))
})

Given('リポジトリの hooks の設定で、`git-sync` が true に設定されている', function (this: World) {
  const repository = sessionRepository(this)
  writeAt(path.join(repository, '.pecot', 'config', 'hooks-config.json'), JSON.stringify({ 'git-sync': true }))
})

Given('リポジトリに、hooks の設定ファイルが無い', function (this: World) {
  sessionRepository(this)
})

Given(/^(?:リポジトリのブランチ `main` に未コミットの変更が無く、)?remote の `main` に新しいコミットがある$/u, function (this: World) {
  pushCommitToRemote(this)
})

Given('remote の `main` に新しいコミットがあり、git が追跡しているファイルに未コミットの変更がある', function (this: World) {
  const state = stateOf(this)
  pushCommitToRemote(this)
  writeAt(path.join(placeOf(state, 'リポジトリ'), 'tracked.txt'), 'uncommitted\n')
})

Given(/^ブランチ `([\w/-]+)` をチェックアウトしていて、未コミットの変更が無い$/u, function (this: World, branch: string) {
  const repository = sessionRepository(this)
  doublesOf(this).git.respond(repository, {
    'rev-parse --abbrev-ref HEAD': { stdout: `${branch}\n`, isOptional: true },
    'branch --show-current': { stdout: `${branch}\n` },
    'diff --quiet': {},
    'diff --staged --quiet': {},
    'pull': { stdout: 'Already up to date.\n' },
  })
})

Given('ステージした変更があり、ステージしていない変更は無い', function (this: World) {
  doublesOf(this).git.respond(sessionRepository(this), { 'diff --quiet': {}, 'diff --staged --quiet': { status: 1 } })
})

Given('`origin` の URL が存在しないリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  const missing = path.join(state.root, 'no-such-remote.git')
  git(state, sessionRepository(this), 'remote', 'set-url', 'origin', missing)
  state.places.set('存在しないリポジトリ', missing)
})

Given(/^Git リポジトリに `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(this)
  pecotDirectory(state.projectDirectory)
})

Given('Git リポジトリに、`.pecot` のディレクトリが無い', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(this)
})

Given(/^Git リポジトリに、内容が `state\/` と `\/\.gitignore` の 2 行の、git が追跡していない `\.pecot\/\.gitignore` がある$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(this)
  writeAt(ignoreFileOf(state.projectDirectory), 'state/\n/.gitignore\n')
})

Given(/^Git リポジトリに、内容が `stale` の 1 行で、git が追跡している `\.pecot\/\.gitignore` がある$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(this)
  writeAt(ignoreFileOf(state.projectDirectory), 'stale\n')
  if (hasDoubles(this)) {
    doublesOf(this).git.respond(state.projectDirectory, { 'ls-files --error-unmatch -- .pecot/.gitignore': { stdout: '.pecot/.gitignore\n' } })
    return
  }
  git(state, state.projectDirectory, 'add', '--force', '.pecot/.gitignore')
  git(state, state.projectDirectory, 'commit', '--quiet', '-m', 'track')
})

// doc string は、Claude Code がフックの標準入力に渡す JSON。<名前> は Given で用意したディレクトリ
When(/^Claude Code が(.*)SessionStart のフックを起動する$/u, function (this: World, condition: string, payload: string) {
  const state = stateOf(this)
  if (condition.startsWith('リポジトリのサブディレクトリをカレントディレクトリにして')) {
    state.processDirectory = path.join(placeOf(state, 'リポジトリ'), 'sub')
    mkdirSync(state.processDirectory)
  }
  state.places.set('Git リポジトリの外のディレクトリ', directoryAt(state, 'outside'))
  state.places.set('削除済みのディレクトリ', path.join(state.root, 'removed'))
  const input = payload.replaceAll(/<([^<>]+)>/gu, (_, name: string) => placeOf(state, name))
  if (state.places.has('remote')) state.headBefore = localHead(state)
  const result = spawnSync('bash', [SESSION_START_HOOK], {
    cwd: state.processDirectory,
    input,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...environmentOf(state),
      ...(hasDoubles(this) && { PATH: `${doublesOf(this).bin}${path.delimiter}${process.env['PATH'] ?? ''}` }),
      CLAUDE_PLUGIN_ROOT: PLUGIN,
      ...(state.projectDirectory !== undefined && { CLAUDE_PROJECT_DIR: state.projectDirectory }),
      ...state.environment,
    },
  })
  state.status = result.status ?? undefined
  state.stdout = result.stdout
  state.stderr = result.stderr
  this.attach(`exit: ${String(result.status)}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`, { mediaType: 'text/plain', fileName: 'hook-output' })
  if (result.status !== 0) throw new Error(`フックが終了コード ${String(result.status)} で終わった: ${result.stderr}`)
})

Then(/^(別のリポジトリのルート|セッションのリポジトリのルート|リポジトリのルート|入力の cwd のリポジトリ|`CLAUDE_PROJECT_DIR` のディレクトリ)に `\.pecot\/\.gitignore` が作成される$/u, function (this: World, place: string) {
  const state = stateOf(this)
  const directory = place === '`CLAUDE_PROJECT_DIR` のディレクトリ' ? state.projectDirectory : placeOf(state, place.replace(/のルート$/u, ''))
  if (directory === undefined) throw new Error('CLAUDE_PROJECT_DIR が設定されていない')
  assertExists(ignoreFileOf(directory), true)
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
  const remote = git(state, placeOf(state, 'remote'), 'rev-parse', 'main')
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
  if (local !== state.headBefore) throw new Error(`ローカルの main が ${state.headBefore} から ${local} に変化した`)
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

After(function (this: World) {
  const state = STATES.get(this)
  if (state !== undefined) rmSync(state.root, { recursive: true, force: true })
})
