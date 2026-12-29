// Claude Code のフックの Scenario の状態と、一時の Git リポジトリの準備
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と step の状態は書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリとフックの中 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, type World } from '@cucumber/cucumber'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'

import { doublesOf, hasDoubles } from './doubles.js'
import type { Doubles } from './doubles.js'

const PLUGIN = path.resolve(import.meta.dirname, '../../..')
const INHERITED = /^(?:GIT_|CLAUDE_|PECOT_|PLUGIN_|XDG_CONFIG_HOME$)/u

export interface HookState {
  root: string
  // `@system` の Scenario だけが使うテストダブル
  doubles: Doubles | undefined
  // doc string の <名前> が指すディレクトリ
  places: Map<string, string>
  projectDirectory: string | undefined
  processDirectory: string
  environment: Record<string, string>
  status: number | undefined
  stdout: string
  stderr: string
  // リポジトリの名前ごとの、フックの起動の前の main の先頭
  headsBefore: Map<string, string>
}

const STATES = new WeakMap<World, HookState>()

export function stateOf(world: World): HookState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const prefix = path.join(tmpdir(), 'claude-code-hooks-')
  const root = realpathSync(mkdtempSync(prefix))
  mkdirSync(path.join(root, 'home'))
  const created: HookState = { root, doubles: hasDoubles(world) ? doublesOf(world) : undefined, places: new Map(), projectDirectory: undefined, processDirectory: root, environment: {}, status: undefined, stdout: '', stderr: '', headsBefore: new Map() }
  STATES.set(world, created)
  return created
}

// 手元の git の設定とセッションの環境変数を、フックと準備の git に引き継がない
function environmentOf(state: HookState): NodeJS.ProcessEnv {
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

export function git(state: HookState, directory: string, ...arguments_: string[]): string {
  const result = spawnSync('git', ['-C', directory, ...arguments_], { env: environmentOf(state), encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${arguments_.join(' ')} が失敗した: ${result.stderr}`)
  return result.stdout.trim()
}

export function directoryAt(state: HookState, ...segments: string[]): string {
  const directory = path.join(state.root, ...segments)
  mkdirSync(directory, { recursive: true })
  return directory
}

export function writeAt(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

export function placeOf(state: HookState, name: string): string {
  const found = state.places.get(name)
  if (found === undefined) throw new Error(`Given で用意していないディレクトリ: <${name}>`)
  return found
}

// 名前のリポジトリを、無ければ 1 件目のコミットを持つ main で作る
export function repositoryOf(state: HookState, name = 'リポジトリ', directory = `repository-${String(state.places.size + 1)}`): string {
  const found = state.places.get(name)
  if (found !== undefined) return found
  const repository = directoryAt(state, directory)
  if (state.doubles !== undefined) {
    mkdirSync(path.join(repository, '.git'))
    state.doubles.git.respond(repository, repositoryReads(repository, { remotes: { origin: 'git@github.com:acme/demo.git' } }))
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

export function pecotDirectory(repository: string): string {
  const directory = path.join(repository, '.pecot')
  mkdirSync(directory, { recursive: true })
  return directory
}

export function ignoreFileOf(directory: string): string {
  return path.join(directory, '.pecot', '.gitignore')
}

export function remoteOf(state: HookState, name = 'リポジトリ'): string {
  return placeOf(state, `${name} の remote`)
}

// origin は bare のリポジトリにして、main の上流にする
function attachRemote(state: HookState, name: string): void {
  if (state.places.has(`${name} の remote`)) return
  const repository = repositoryOf(state, name)
  const remote = `${repository}-remote.git`
  git(state, state.root, 'clone', '--quiet', '--bare', repository, remote)
  git(state, repository, 'remote', 'add', 'origin', remote)
  git(state, repository, 'fetch', '--quiet', 'origin')
  git(state, repository, 'branch', '--quiet', '--set-upstream-to=origin/main', 'main')
  state.places.set(`${name} の remote`, remote)
}

// Claude Code がセッションを開くリポジトリ
export function sessionRepository(state: HookState): string {
  if (state.doubles === undefined) attachRemote(state, 'リポジトリ')
  else repositoryOf(state)
  state.projectDirectory = placeOf(state, 'リポジトリ')
  return state.projectDirectory
}

export function pushCommitToRemote(state: HookState, name = 'リポジトリ'): void {
  attachRemote(state, name)
  const other = `${placeOf(state, name)}-pusher`
  git(state, state.root, 'clone', '--quiet', remoteOf(state, name), other)
  writeAt(path.join(other, 'remote.txt'), 'second\n')
  git(state, other, 'add', 'remote.txt')
  git(state, other, 'commit', '--quiet', '-m', 'second')
  git(state, other, 'push', '--quiet', 'origin', 'main')
}

export function localHead(state: HookState, name = 'リポジトリ'): string {
  return git(state, placeOf(state, name), 'rev-parse', 'main')
}

export function repositoryIn(world: World): string {
  return placeOf(stateOf(world), 'リポジトリ')
}

export function isIgnored(state: HookState, repository: string, file: string): boolean {
  const result = spawnSync('git', ['-C', repository, 'check-ignore', '--quiet', file], { env: environmentOf(state), encoding: 'utf8' })
  if (result.status !== 0 && result.status !== 1) throw new Error(`git check-ignore が失敗した: ${result.stderr}`)
  return result.status === 0
}

export function assertExists(file: string, isExpected: boolean): void {
  if (existsSync(file) !== isExpected) throw new Error(`${file} が${isExpected ? '作成されていない' : '作成された'}`)
}

// 直下にリポジトリ app と docs がある、Git リポジトリでないディレクトリを、セッションのディレクトリにする
export function twoRepositories(state: HookState): void {
  const parent = directoryAt(state, 'home-user')
  state.places.set('/home/user', parent)
  repositoryOf(state, 'app', path.join('home-user', 'app'))
  repositoryOf(state, 'docs', path.join('home-user', 'docs'))
  state.projectDirectory = parent
  state.processDirectory = parent
}

export function writeHooksConfig(repository: string, content: string): void {
  writeAt(path.join(repository, '.pecot', 'config', 'hooks-config.json'), content)
}

// payload は、Claude Code がフックの標準入力に渡す JSON。<名前> は Given で用意した値、/home/user は一時のディレクトリにする
export function runHook(world: World, script: string, payload: string): void {
  const state = stateOf(world)
  const parent = state.places.get('/home/user')
  const named = payload.replaceAll(/<([^<>]+)>/gu, (_, name: string) => placeOf(state, name))
  const input = parent === undefined ? named : named.split('/home/user').join(parent)
  for (const name of state.places.keys()) {
    if (state.places.has(`${name} の remote`)) state.headsBefore.set(name, localHead(state, name))
  }
  const result = spawnSync('bash', [path.join(PLUGIN, 'hooks', script)], {
    cwd: state.processDirectory,
    input,
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...environmentOf(state),
      ...(state.doubles !== undefined && { PATH: `${state.doubles.bin}${path.delimiter}${process.env['PATH'] ?? ''}` }),
      CLAUDE_PLUGIN_ROOT: PLUGIN,
      ...(state.projectDirectory !== undefined && { CLAUDE_PROJECT_DIR: state.projectDirectory }),
      ...state.environment,
    },
  })
  state.status = result.status ?? undefined
  state.stdout = result.stdout
  state.stderr = result.stderr
  world.attach(`exit: ${String(result.status)}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`, { mediaType: 'text/plain', fileName: 'hook-output' })
  if (result.status !== 0) throw new Error(`フックが終了コード ${String(result.status)} で終わった: ${result.stderr}`)
}

After(function (this: World) {
  const state = STATES.get(this)
  if (state !== undefined) rmSync(state.root, { recursive: true, force: true })
})
