// `.pecotv` の下のドラフトを git の管理の対象から外すフックの Scenario の step
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と step の状態は書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリとフックの中 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'

const PLUGIN = path.resolve(import.meta.dirname, '../../..')
const DOUBLES = path.resolve(import.meta.dirname, '../doubles')
const INHERITED = /^(?:GIT_|CLAUDE_|PECOTV_|XDG_CONFIG_HOME$)/u
const EXACT_MATCHER = /^[\w\s,|-]*$/u
const IGNORE_FILE = path.join('.pecotv', '.gitignore')
const DIAGRAM_DRAFT = path.join('.pecotv', 'work', 'drawio', 'web-db.drawio')

interface HooksFile { readonly hooks: Readonly<Record<string, readonly HookGroup[]>> }
interface HookGroup { readonly matcher?: string, readonly hooks: readonly { readonly type: string, readonly command?: string }[] }
interface HookInput { readonly hook_event_name: string, readonly tool_name?: string, readonly command_name?: string, readonly source?: string }

interface State {
  readonly root: string
  // doc string の名前が指すディレクトリ
  readonly places: Map<string, string>
  projectDirectory: string
  // git と jq のテストダブルのディレクトリ。実物を使う Scenario では undefined
  doubles: string | undefined
  output: string
}

const states = new WeakMap<AssertWorld, State>()

function stateOf(world: AssertWorld): State {
  const found = states.get(world)
  if (found !== undefined) return found
  const prefix = path.join(tmpdir(), 'pecotv-draft-files-')
  const root = realpathSync(mkdtempSync(prefix))
  const created: State = { root, places: new Map(), projectDirectory: root, doubles: undefined, output: '' }
  states.set(world, created)
  return created
}

function environmentOf(state: State): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !INHERITED.test(name))),
    HOME: state.root,
    GIT_CEILING_DIRECTORIES: state.root,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'pecot',
    GIT_AUTHOR_EMAIL: 'pecot@example.com',
    GIT_COMMITTER_NAME: 'pecot',
    GIT_COMMITTER_EMAIL: 'pecot@example.com',
  }
}

function git(state: State, directory: string, ...arguments_: string[]): string {
  const child = spawnSync('git', ['-C', directory, ...arguments_], { encoding: 'utf8', env: environmentOf(state) })
  assert.equal(child.status, 0, `git ${arguments_.join(' ')}: ${child.stderr}`)
  return child.stdout
}

function placeOf(state: State, name: string): string {
  const found = state.places.get(name)
  assert.ok(found !== undefined, `Given で用意していないディレクトリ: ${name}`)
  return found
}

function createDirectory(state: State, name: string, ...segments: readonly string[]): string {
  const directory = path.join(state.root, ...segments)
  mkdirSync(directory, { recursive: true })
  state.places.set(name, directory)
  return directory
}

function createRepository(state: State, name: string, ...segments: readonly string[]): string {
  const repository = createDirectory(state, name, ...segments)
  git(state, repository, 'init', '--quiet', '--initial-branch=main')
  writeFileSync(path.join(repository, 'index.html'), '<title>acme</title>\n')
  git(state, repository, 'add', 'index.html')
  git(state, repository, 'commit', '--quiet', '-m', 'first')
  return repository
}

function sessionRepository(world: AssertWorld): string {
  const state = stateOf(world)
  state.projectDirectory = createRepository(state, '<リポジトリ>', 'repository')
  return state.projectDirectory
}

function write(directory: string, file: string, content: string): void {
  const target = path.join(directory, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, content)
}

// matcher の判定は、公式の文書の Matcher patterns と同じにする
function isMatched(matcher: string, value: string): boolean {
  if (matcher === '' || matcher === '*') return true
  if (EXACT_MATCHER.test(matcher)) return matcher.split(/[,|]/u).some(name => name.trim() === value)
  // eslint-disable-next-line security/detect-non-literal-regexp -- hooks.json の matcher
  return new RegExp(matcher, 'u').test(value)
}

function commandsFor(input: HookInput): string[] {
  const source = readFileSync(path.join(PLUGIN, 'hooks', 'hooks.json'), 'utf8')
  // eslint-disable-next-line no-restricted-syntax -- hooks.json の形は plugin-manifests.test.ts が確かめる
  const { hooks } = JSON.parse(source) as HooksFile
  const value = input.command_name ?? input.tool_name ?? input.source ?? ''
  return (hooks[input.hook_event_name] ?? [])
    .filter(({ matcher = '' }) => isMatched(matcher, value))
    .flatMap(group => group.hooks.flatMap(({ command }) => command ?? []))
}

function installDoubles(state: State): string {
  const bin = path.join(state.root, 'doubles')
  mkdirSync(bin)
  for (const name of ['git', 'jq']) {
    const file = path.join(bin, name)
    writeFileSync(file, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(DOUBLES, `${name}.mjs`))} "$@"\n`)
    chmodSync(file, 0o755)
  }
  return bin
}

function runHooks(world: AssertWorld, payload: string): void {
  const state = stateOf(world)
  const names = state.places.keys().toArray().toSorted((a, b) => b.length - a.length)
  let block = payload
  for (const name of names) block = block.replaceAll(`"cwd": "${name}`, () => `"cwd": "${placeOf(state, name)}`)
  const environment: NodeJS.ProcessEnv = { ...environmentOf(state), CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PROJECT_DIR: state.projectDirectory }
  if (state.doubles !== undefined) {
    environment['PATH'] = `${state.doubles}${path.delimiter}${process.env['PATH'] ?? ''}`
    environment['FAKE_GIT_REPOSITORY'] = placeOf(state, '<リポジトリ>')
    environment['FAKE_PROBLEMS'] = path.join(state.root, 'problems')
  }
  // eslint-disable-next-line no-restricted-syntax -- Scenario の doc string に記載した、フックの入力
  const commands = commandsFor(JSON.parse(block) as HookInput)
  for (const command of commands) {
    const child = spawnSync('bash', ['-c', command], { cwd: state.projectDirectory, encoding: 'utf8', input: block, env: environment, timeout: 60_000 })
    world.attach(`$ ${command}\nexit: ${String(child.status)}\nstdout:\n${child.stdout}\nstderr:\n${child.stderr}`, { mediaType: 'text/plain', fileName: 'フックの出力' })
    assert.equal(child.status, 0, child.stderr)
    state.output += child.stdout
  }
}

function assertCreated(directory: string, isExpected: boolean, file = IGNORE_FILE): void {
  const target = path.join(directory, file)
  assert.equal(existsSync(target), isExpected, `${target} が${isExpected ? '作成されていない' : '作成された'}`)
}

function assertUntrackedHidden(state: State, repository: string, file: string): void {
  assert.ok(existsSync(path.join(repository, file)))
  assert.doesNotMatch(git(state, repository, 'status', '--porcelain', '--untracked-files=all'), /\.pecotv/u)
}

Given('Git リポジトリに `.pecotv` のディレクトリが無い', function (this: AssertWorld) {
  assertCreated(sessionRepository(this), false, '.pecotv')
})

Given('利用者がリポジトリのルートで Claude Code を起動した', function (this: AssertWorld) {
  sessionRepository(this)
})

Given('Claude が、同じリポジトリの worktree に移動した', function (this: AssertWorld) {
  const state = stateOf(this)
  const worktree = path.join(state.root, 'worktree')
  git(state, placeOf(state, '<リポジトリ>'), 'worktree', 'add', '--quiet', '-b', 'feature', worktree)
  state.places.set('<worktree>', worktree)
})

Given('利用者がリポジトリのサブディレクトリ `web` で Claude Code を起動した', function (this: AssertWorld) {
  const state = stateOf(this)
  state.projectDirectory = createDirectory(state, 'web', 'repository', 'web')
  createRepository(state, '<リポジトリ>', 'repository')
})

Given(/^Claude が、Git リポジトリの外の `\/tmp\/export` に移動した$/u, function (this: AssertWorld) {
  const state = stateOf(this)
  createDirectory(state, '/tmp/export', 'export')
  state.doubles = installDoubles(state)
})

Given(/^リポジトリに、前に作成した図のドラフトの `\.pecotv\/work\/drawio\/web-db\.drawio` がある$/u, function (this: AssertWorld) {
  write(sessionRepository(this), DIAGRAM_DRAFT, '<mxfile/>\n')
})

Given(/^ブランチの切り替えで、`\.pecotv\/\.gitignore` が削除された$/u, function (this: AssertWorld) {
  const state = stateOf(this)
  const repository = placeOf(state, '<リポジトリ>')
  git(state, repository, 'switch', '--quiet', '-c', 'tracked')
  write(repository, IGNORE_FILE, '*\n')
  git(state, repository, 'add', '--force', IGNORE_FILE)
  git(state, repository, 'commit', '--quiet', '-m', 'track')
  git(state, repository, 'switch', '--quiet', 'main')
  assertCreated(repository, false)
})

Given(/^ディレクトリ `\/home\/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある$/u, function (this: AssertWorld) {
  const state = stateOf(this)
  state.projectDirectory = createDirectory(state, '/home/user', 'home-user')
  for (const name of ['app', 'docs']) createRepository(state, name, 'home-user', name)
})

Given(/^ディレクトリ `\/home\/user\/notes` は Git リポジトリでなく、直下に Git リポジトリが無い$/u, function (this: AssertWorld) {
  const state = stateOf(this)
  state.projectDirectory = createDirectory(state, '/home/user/notes', 'home-user', 'notes')
  mkdirSync(path.join(state.projectDirectory, 'drafts'))
})

Given(/^内容が `tmp\/` の 1 行の `\.pecotv\/\.gitignore` を、git が追跡している$/u, function (this: AssertWorld) {
  const state = stateOf(this)
  const repository = sessionRepository(this)
  write(repository, IGNORE_FILE, 'tmp/\n')
  git(state, repository, 'add', '--force', IGNORE_FILE)
  git(state, repository, 'commit', '--quiet', '-m', 'track')
})

When(/^利用者が .*`\/(?:pecot-v:)?v-drawio.*` を実行する$/u, function (this: AssertWorld, payload: string) {
  runHooks(this, payload)
})

When(/^Claude が `pecot-v:[a-z-]+` のスキルを実行する$/u, function (this: AssertWorld, payload: string) {
  runHooks(this, payload)
})

When('利用者が、そのリポジトリでセッションを開始する', function (this: AssertWorld, payload: string) {
  runHooks(this, payload)
})

Then(/^v-(?:drawio|evidence) が作成したドラフトの `([^`]+)` が、(`git status`|worktree の `git status`) に表示されない$/u, function (this: AssertWorld, file: string, command: string) {
  const state = stateOf(this)
  const repository = placeOf(state, command.startsWith('worktree') ? '<worktree>' : '<リポジトリ>')
  write(repository, file, 'draft\n')
  assertUntrackedHidden(state, repository, file)
})

Then(/^`\.pecotv\/work\/drawio\/web-db\.drawio` が、`git status` に表示されない$/u, function (this: AssertWorld) {
  const state = stateOf(this)
  assertUntrackedHidden(state, placeOf(state, '<リポジトリ>'), DIAGRAM_DRAFT)
})

Then(/^`\.pecotv\/\.gitignore` の(?:コミット|修正)の案内が、Claude に表示されない$/u, function (this: AssertWorld) {
  assert.doesNotMatch(stateOf(this).output, /\.pecotv\/\.gitignore/u)
})

Then(/^(?:リポジトリのルートに )?`\.pecotv\/\.gitignore` が作成される$/u, function (this: AssertWorld) {
  assertCreated(placeOf(stateOf(this), '<リポジトリ>'), true)
})

Then(/^`\.pecotv\/README\.md` と `\.pecotv\/CHANGELOG\.md` が作成されない$/u, function (this: AssertWorld) {
  const repository = placeOf(stateOf(this), '<リポジトリ>')
  for (const name of ['README.md', 'CHANGELOG.md']) assertCreated(repository, false, path.join('.pecotv', name))
})

Then(/^`(web|\/home\/user)` に `\.pecotv` のディレクトリが作成されない$/u, function (this: AssertWorld, name: string) {
  assertCreated(placeOf(stateOf(this), name), false, '.pecotv')
})

Then(/^`app` と `docs` に `\.pecotv\/\.gitignore` が作成される$/u, function (this: AssertWorld) {
  for (const name of ['app', 'docs']) assertCreated(placeOf(stateOf(this), name), true)
})

Then(/^`\/home\/user\/notes` に `\.pecotv\/\.gitignore` が作成されない$/u, function (this: AssertWorld) {
  assertCreated(placeOf(stateOf(this), '/home/user/notes'), false)
})

Then(/^`\.pecotv\/\.gitignore` の内容が、`tmp\/` の 1 行のままになる$/u, function (this: AssertWorld) {
  const repository = placeOf(stateOf(this), '<リポジトリ>')
  assert.equal(readFileSync(path.join(repository, IGNORE_FILE), 'utf8'), 'tmp/\n')
})

After(function (this: AssertWorld) {
  const state = states.get(this)
  if (state === undefined) return
  const file = path.join(state.root, 'problems')
  const problems = existsSync(file) ? readFileSync(file, 'utf8') : ''
  rmSync(state.root, { recursive: true, force: true })
  assert.equal(problems, '')
})
