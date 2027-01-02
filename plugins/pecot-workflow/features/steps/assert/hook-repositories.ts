// フックの対象のリポジトリと、`.pecot` のファイル・remote・ブランチの step
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリとフックの中 */
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { type DataTable, Given, Then, When, type World } from '@cucumber/cucumber'

import { doublesOf } from './doubles.js'
import { assertExists, attachRemote, directoryAt, git, ignoreFileOf, isIgnored, localHead, pecotDirectory, placeOf, pushCommitToRemote, remoteOf, repositoryOf, sessionRepository, stateOf, writeAt, writeHooksConfig } from './hook-world.js'

const HOOKS_CONFIG = '.pecot/config/hooks-config.json'
const STALE = 'stale\n'

// シナリオの文の「リポジトリ」か「`app` と `docs`」が指すリポジトリの名前
function namesOf(text: string): readonly string[] {
  return text.trim().replaceAll('`', '').split(' と ')
}

function subdirectoryOf(world: World, name: string, ...segments: readonly string[]): string {
  const directory = path.join(repositoryOf(stateOf(world), name), ...segments)
  mkdirSync(directory, { recursive: true })
  return directory
}

function sessionFile(world: World, ...segments: readonly string[]): string {
  return path.join(placeOf(stateOf(world), 'リポジトリ'), ...segments)
}

function pecotOf(world: World, name: string): string {
  return path.join(placeOf(stateOf(world), name), '.pecot')
}

function untrackedFiles(world: World): readonly string[] {
  const state = stateOf(world)
  return git(state, placeOf(state, 'リポジトリ'), 'status', '--porcelain', '--untracked-files=all').split('\n')
}

Given(/^(リポジトリ|`app` |`app` と `docs` )に、`\.pecot` のディレクトリがある$/u, function (this: World, text: string) {
  if (text === 'リポジトリ') sessionRepository(this)
  for (const name of namesOf(text)) {
    const repository = repositoryOf(stateOf(this), name)
    pecotDirectory(repository)
    assertExists(ignoreFileOf(repository), false)
  }
})

Given(/^(リポジトリ|`app` と `docs` )に、`\.pecot` のディレクトリが無い$/u, function (this: World, text: string) {
  if (text === 'リポジトリ') sessionRepository(this)
  for (const name of namesOf(text)) assertExists(pecotOf(this, name), false)
})

Given('フックの環境変数 `CLAUDE_PROJECT_DIR` が、`app` のルートになっている', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = repositoryOf(state, 'app')
})

Given('フックの環境変数 `CLAUDE_PROJECT_DIR` が、`app` のサブディレクトリになっている', function (this: World) {
  stateOf(this).projectDirectory = subdirectoryOf(this, 'app', 'sub')
})

Given('フックの環境変数 `CLAUDE_PROJECT_DIR` が、Git リポジトリの外のディレクトリになっている', function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = directoryAt(state, 'project-directory')
})

Given('フックの環境変数に、`CLAUDE_PROJECT_DIR` が無い', function (this: World) {
  stateOf(this).projectDirectory = undefined
})

Given('フックの環境変数 `GIT_DIR` と `GIT_WORK_TREE` が、`docs` を指している', function (this: World) {
  const state = stateOf(this)
  const other = repositoryOf(state, 'docs')
  state.environment = { GIT_DIR: path.join(other, '.git'), GIT_WORK_TREE: other }
})

Given('フックの入力の cwd が、`app` のルートになっている', function (this: World) {
  const state = stateOf(this)
  state.inputDirectory = repositoryOf(state, 'app')
})

Given('フックの入力の cwd が、`docs` のサブディレクトリになっている', function (this: World) {
  stateOf(this).inputDirectory = subdirectoryOf(this, 'docs', 'a', 'b')
})

Given('フックの入力の cwd が、Git リポジトリの外のディレクトリになっている', function (this: World) {
  const state = stateOf(this)
  state.inputDirectory = directoryAt(state, 'input-cwd')
})

Given('フックの入力の cwd が、削除済みのディレクトリになっている', function (this: World) {
  const state = stateOf(this)
  state.inputDirectory = path.join(state.root, 'removed')
})

Given('フックの入力に、cwd が無い', function (this: World) {
  stateOf(this).inputDirectory = undefined
})

Given('フックのカレントディレクトリが、`app` のサブディレクトリになっている', function (this: World) {
  stateOf(this).processDirectory = subdirectoryOf(this, 'app', 'sub')
})

Given('フックのカレントディレクトリが、Git リポジトリの外のディレクトリになっている', function (this: World) {
  const state = stateOf(this)
  state.processDirectory = directoryAt(state, 'process-cwd')
})

Given(/^フックの(入力の cwd とカレントディレクトリ|環境変数 `CLAUDE_PROJECT_DIR` のディレクトリ)に、`\.pecot` のディレクトリがある$/u, function (this: World, place: string) {
  for (const directory of hookDirectories(this, place)) pecotDirectory(directory)
})

// フックに渡すディレクトリのうち、シナリオの文に記載したもの
function hookDirectories(world: World, place: string): readonly string[] {
  const { inputDirectory, processDirectory, projectDirectory } = stateOf(world)
  const directories = place.startsWith('入力') ? [inputDirectory, processDirectory] : [projectDirectory]
  return directories.map((directory) => {
    if (directory === undefined) throw new Error(`Given で用意していないディレクトリ: ${place}`)
    return directory
  })
}

Given('remote の `main` に、新しいコミットがある', function (this: World) {
  sessionRepository(this)
  pushCommitToRemote(stateOf(this))
})

Given('`app` と `docs` の remote の `main` に、新しいコミットがある', function (this: World) {
  for (const name of ['app', 'docs']) pushCommitToRemote(stateOf(this), name)
})

Given('remote の URL が、存在しないリポジトリを指している', function (this: World) {
  const state = stateOf(this)
  const repository = sessionRepository(this)
  const missing = path.join(state.root, 'no-such-remote.git')
  attachRemote(state, 'リポジトリ')
  git(state, repository, 'remote', 'set-url', 'origin', missing)
  state.places.set('接続できない remote', missing)
})

Given(/^リポジトリで、ブランチ `([\w/-]+)` がチェックアウトされている$/u, function (this: World, branch: string) {
  doublesOf(this).git.respond(sessionRepository(this), { 'branch --show-current': { stdout: `${branch}\n` }, 'pull': { stdout: 'Already up to date.\n' } })
})

Given('リポジトリに、未コミットの変更が無い', function (this: World) {
  const state = stateOf(this)
  const repository = sessionRepository(this)
  if (state.doubles !== undefined) {
    state.doubles.git.respond(repository, { 'diff --quiet': {}, 'diff --staged --quiet': {} })
    return
  }
  const changes = git(state, repository, 'status', '--porcelain', '--untracked-files=no')
  if (changes !== '') throw new Error(`未コミットの変更がある:\n${changes}`)
})

Given('リポジトリに、ステージしていない変更がある', function (this: World) {
  writeAt(path.join(sessionRepository(this), 'tracked.txt'), 'uncommitted\n')
})

Given('リポジトリに、ステージした変更だけがある', function (this: World) {
  const state = stateOf(this)
  const repository = sessionRepository(this)
  if (state.doubles !== undefined) {
    state.doubles.git.respond(repository, { 'diff --quiet': {}, 'diff --staged --quiet': { status: 1 } })
    return
  }
  writeAt(path.join(repository, 'tracked.txt'), 'staged\n')
  git(state, repository, 'add', 'tracked.txt')
})

Given('リポジトリの `.pecot\\/config` に、`hooks-config.json.sample` がある', function (this: World) {
  writeAt(sessionFile(this, `${HOOKS_CONFIG}.sample`), '{}\n')
})

Given('リポジトリに、設定ファイルを管理の対象にしていない、git が追跡していない `.pecot\\/.gitignore` がある', function (this: World) {
  writeAt(ignoreFileOf(sessionRepository(this)), 'state/\n/.gitignore\n')
})

Given('リポジトリに、git が追跡している `.pecot\\/.gitignore` がある', function (this: World) {
  const state = stateOf(this)
  const repository = sessionRepository(this)
  writeAt(ignoreFileOf(repository), STALE)
  if (state.doubles !== undefined) {
    state.doubles.git.respond(repository, { 'ls-files --error-unmatch -- .pecot/.gitignore': { stdout: '.pecot/.gitignore\n' } })
    return
  }
  git(state, repository, 'add', '--force', '.pecot/.gitignore')
  git(state, repository, 'commit', '--quiet', '-m', 'track')
})

When('利用者が、リポジトリに `.pecot\\/config\\/hooks-config.json` を作成する', function (this: World) {
  writeHooksConfig(placeOf(stateOf(this), 'リポジトリ'), '{"git-sync": true}\n')
})

Then(/^(リポジトリ|`app` |`docs` |`app` と `docs` )(?:のルート)?に、`\.pecot\/\.gitignore` が作成され(る|ない)$/u, function (this: World, text: string, ending: string) {
  for (const name of namesOf(text)) assertExists(path.join(pecotOf(this, name), '.gitignore'), ending === 'る')
})

Then(/^フックの(入力の cwd とカレントディレクトリ|環境変数 `CLAUDE_PROJECT_DIR` のディレクトリ)に、`\.pecot\/\.gitignore` が作成されない$/u, function (this: World, place: string) {
  for (const directory of hookDirectories(this, place)) assertExists(ignoreFileOf(directory), false)
})

Then(/^(リポジトリ|`\/home\/user` )に、`\.pecot` のディレクトリが作成されない$/u, function (this: World, place: string) {
  assertExists(pecotOf(this, place.replaceAll('`', '').trim()), false)
})

Then(/^リポジトリに、`(\.pecot\/(?:README\.md|CHANGELOG\.md|config\/hooks-config\.json))` が作成されない$/u, function (this: World, file: string) {
  assertExists(sessionFile(this, file), false)
})

Then(/^(リポジトリ|`app` )の `main` が、remote の `main` と同じコミットになる$/u, function (this: World, text: string) {
  const state = stateOf(this)
  const [name = ''] = namesOf(text)
  const remote = git(state, remoteOf(state, name), 'rev-parse', 'main')
  const local = localHead(state, name)
  if (local !== remote) throw new Error(`${name} の main が ${local}、remote の main が ${remote}`)
})

Then(/^(リポジトリ|`docs` )の `main` のコミットが、変化しない$/u, function (this: World, text: string) {
  const state = stateOf(this)
  const [name = ''] = namesOf(text)
  const before = state.headsBefore.get(name)
  const local = localHead(state, name)
  if (local !== before) throw new Error(`${name} の main が ${String(before)} から ${local} に変化した`)
})

Then(/^リポジトリで、`git pull` が(実行されない| 1 回実行される)$/u, function (this: World, expected: string) {
  const count = doublesOf(this).git.calls().filter(call => call.arguments[0] === 'pull').length
  if (count !== (expected === '実行されない' ? 0 : 1)) throw new Error(`git pull の回数: ${String(count)}`)
})

Then('remote に接続できなかった理由が出力される', function (this: World) {
  const state = stateOf(this)
  if (!state.stderr.includes('fatal:') || !state.stderr.includes(placeOf(state, '接続できない remote'))) throw new Error(`標準エラー: ${state.stderr}`)
})

Then('git の追跡していないファイルの一覧に、`.pecot\\/config\\/hooks-config.json` が表示される', function (this: World) {
  const files = untrackedFiles(this)
  if (!files.includes(`?? ${HOOKS_CONFIG}`)) throw new Error(`git status:\n${files.join('\n')}`)
})

Then('git の追跡していないファイルの一覧に、`hooks-config.json.sample` が表示されない', function (this: World) {
  const files = untrackedFiles(this)
  if (files.some(file => file.includes('hooks-config.json.sample'))) throw new Error(`git status:\n${files.join('\n')}`)
})

Then('プロジェクトの設定ファイル `.pecot\\/config\\/projects\\/x.json` を、git が無視しない', function (this: World) {
  const state = stateOf(this)
  const file = '.pecot/config/projects/x.json'
  writeAt(sessionFile(this, file), '{}\n')
  if (isIgnored(state, placeOf(state, 'リポジトリ'), file)) throw new Error(`${file} が無視される`)
})

Then('`.pecot` の次のパスを、git が無視する', function (this: World, table: DataTable) {
  const state = stateOf(this)
  const repository = placeOf(state, 'リポジトリ')
  const kept: string[] = []
  for (const { 'パス': relative = '', '種類': kind } of table.hashes()) {
    const target = path.join(repository, '.pecot', relative)
    if (kind === 'シンボリックリンク') symlinkSync(directoryAt(state, 'shared-work'), target)
    else if (!existsSync(target)) writeAt(target, 'x\n')
    if (!isIgnored(state, repository, `.pecot/${relative}`)) kept.push(relative)
  }
  if (kept.length > 0) throw new Error(`無視されないパス: ${kept.join(', ')}`)
})

Then('リポジトリの `.pecot\\/.gitignore` が、設定ファイルを管理する内容に変わる', function (this: World) {
  const lines = readFileSync(sessionFile(this, '.pecot', '.gitignore'), 'utf8').split('\n')
  if (lines.includes('state/') || lines.includes('/.gitignore') || !lines.includes('!/config/')) throw new Error(`内容:\n${lines.join('\n')}`)
})

Then('リポジトリの `.pecot\\/.gitignore` の内容が、変化しない', function (this: World) {
  const content = readFileSync(sessionFile(this, '.pecot', '.gitignore'), 'utf8')
  if (content !== STALE) throw new Error(`内容:\n${content}`)
})

Then('git の変更の一覧に、何も表示されない', function (this: World) {
  const state = stateOf(this)
  const status = git(state, placeOf(state, 'リポジトリ'), 'status', '--porcelain')
  if (status !== '') throw new Error(`git status:\n${status}`)
})
