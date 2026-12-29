// PreToolUse・UserPromptSubmit のフックと、対象のリポジトリが複数の Scenario の step
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { assertExists, git, localHead, pecotDirectory, placeOf, pushCommitToRemote, remoteOf, repositoryIn, repositoryOf, runHook, stateOf, twoRepositories, writeAt, writeHooksConfig } from './hook-world.js'

const PRE_TOOL_USE = z.looseObject({ tool_name: z.enum(['Bash', 'Skill']) })
const OUTPUT = z.looseObject({ hookSpecificOutput: z.looseObject({ permissionDecision: z.string().optional(), additionalContext: z.string().optional() }) })
const PRE_TOOL_USE_SCRIPTS = { Bash: 'pre-tool-use-bash.sh', Skill: 'pre-tool-use-skill.sh' }
const REPOSITORIES = ['app', 'docs']

function sessionInRepository(world: World): string {
  const state = stateOf(world)
  state.projectDirectory = repositoryOf(state)
  return state.projectDirectory
}

function pecotPath(world: World, name: string, ...segments: readonly string[]): string {
  return path.join(placeOf(stateOf(world), name), '.pecot', ...segments)
}

function hookOutput(world: World): z.infer<typeof OUTPUT>['hookSpecificOutput'] {
  const { stdout } = stateOf(world)
  return stdout.trim() === '' ? {} : OUTPUT.parse(JSON.parse(stdout)).hookSpecificOutput
}

function assertDecision(world: World, isExpected: (decision: string | undefined) => boolean): void {
  const decision = hookOutput(world).permissionDecision
  if (!isExpected(decision)) throw new Error(`permissionDecision: ${String(decision)}`)
}

Given('pecot-workflow のプラグインが有効になっている', function (this: World) {
  sessionInRepository(this)
})

Given(/^ディレクトリ `\/home\/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある$/u, function (this: World) {
  twoRepositories(stateOf(this))
})

Given(/^Claude Code が `\/home\/user` で開始されている$/u, function (this: World) {
  const state = stateOf(this)
  state.projectDirectory = placeOf(state, '/home/user')
})

Given(/^セッションの一時フォルダのパスが `([^`]+)` になっている$/u, function (this: World, directory: string) {
  sessionInRepository(this)
  stateOf(this).places.set('セッションの一時フォルダ', directory)
})

Given('どちらのリポジトリにも `.pecot` のディレクトリが無い', function (this: World) {
  for (const name of REPOSITORIES) assertExists(pecotPath(this, name), false)
})

Given(/^`app` と `docs` に `\.pecot` のディレクトリがあり、`\.pecot\/\.gitignore` が無い$/u, function (this: World) {
  for (const name of REPOSITORIES) pecotDirectory(placeOf(stateOf(this), name))
})

Given('Git リポジトリに `.pecot` のディレクトリが無い', function (this: World) {
  sessionInRepository(this)
})

Given(/^Git リポジトリに `\.pecot\/config\/hooks-config\.json` が無い$/u, function (this: World) {
  sessionInRepository(this)
})

Given(/^(`app`|`app` と `docs`) の `\.pecot\/config\/hooks-config\.json` で、`([a-z-]+)` が (true|false) に設定されている$/u, function (this: World, names: string, key: string, value: string) {
  for (const name of names.replaceAll('`', '').split(' と ')) writeHooksConfig(placeOf(stateOf(this), name), `{"${key}": ${value}}`)
})

Given(/^`\.pecot\/config\/hooks-config\.json` で、`([a-z-]+)` が (true|false) に設定されている$/u, function (this: World, key: string, value: string) {
  writeHooksConfig(sessionInRepository(this), `{"${key}": ${value}}`)
})

Given(/^`\.pecot\/config\/hooks-config\.json` に `([^`]+)` と記載されている$/u, function (this: World, content: string) {
  writeHooksConfig(sessionInRepository(this), content)
})

Given(/^`docs` に `\.pecot\/config\/hooks-config\.json` が無い$/u, function (this: World) {
  assertExists(pecotPath(this, 'docs', 'config', 'hooks-config.json'), false)
})

Given('`app` と `docs` の remote の `main` に、新しいコミットがある', function (this: World) {
  for (const name of REPOSITORIES) pushCommitToRemote(stateOf(this), name)
})

Given('Claude Code がそのリポジトリでセッションを開始した', function (this: World) {
  runHook(this, 'session-start.sh', JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: '<リポジトリ>' }))
})

When(/^Claude が .*を実行する$/u, function (this: World, payload: string) {
  runHook(this, PRE_TOOL_USE_SCRIPTS[PRE_TOOL_USE.parse(JSON.parse(payload)).tool_name], payload)
})

When(/^利用者が (?:`\/home\/user` で開始したスレッドで )?`\/pecot-w:w-ready` を実行する$/u, function (this: World, payload: string) {
  runHook(this, 'user-prompt-submit.sh', payload)
})

When(/^Claude Code が(?: `\/home\/user` で)?セッションを開始する$/u, function (this: World, payload: string) {
  runHook(this, 'session-start.sh', payload)
})

When(/^利用者が `\.pecot\/config\/hooks-config\.json` を作成し、`git status` を実行する$/u, function (this: World, command: string) {
  const state = stateOf(this)
  const repository = repositoryIn(this)
  writeHooksConfig(repository, '{"git-sync": true}\n')
  writeAt(path.join(repository, '.pecot', 'config', 'hooks-config.json.sample'), '{}\n')
  state.stdout = git(state, repository, ...command.split(' ').slice(1))
})

Then('コマンドが実行されずに拒否される', function (this: World) {
  assertDecision(this, decision => decision === 'deny')
})

Then('コマンドが拒否されない', function (this: World) {
  assertDecision(this, decision => decision !== 'deny')
})

Then('利用者への確認が表示されずに、コマンドが実行される', function (this: World) {
  assertDecision(this, decision => decision === 'allow')
})

Then(/^`\.pecot\/work\/` の案内が Claude に表示されない$/u, function (this: World) {
  const context = hookOutput(this).additionalContext ?? ''
  if (context.includes('.pecot/work/')) throw new Error(`additionalContext: ${context}`)
})

Then('標準エラーに `failed to parse hooks-config.json` が出力される', function (this: World) {
  const { stderr } = stateOf(this)
  if (!stderr.includes('failed to parse hooks-config.json')) throw new Error(`標準エラー: ${stderr}`)
})

Then(/^`app` と `docs` に、`\.pecot\/\.gitignore` が作成される$/u, function (this: World) {
  for (const name of REPOSITORIES) assertExists(pecotPath(this, name, '.gitignore'), true)
})

Then(/^`\/home\/user` に `\.pecot` のディレクトリが作成されない$/u, function (this: World) {
  assertExists(pecotPath(this, '/home/user'), false)
})

Then(/^`\.pecot\/README\.md` と `\.pecot\/CHANGELOG\.md` が作成されない$/u, function (this: World) {
  for (const name of ['README.md', 'CHANGELOG.md']) assertExists(pecotPath(this, 'リポジトリ', name), false)
})

Then(/^`\.pecot\/config\/hooks-config\.json` が作成されない$/u, function (this: World) {
  assertExists(pecotPath(this, 'リポジトリ', 'config', 'hooks-config.json'), false)
})

Then('`app` の `main` の先頭が、remote の `main` の先頭のコミットになる', function (this: World) {
  const state = stateOf(this)
  const remote = git(state, remoteOf(state, 'app'), 'rev-parse', 'main')
  const local = localHead(state, 'app')
  if (local !== remote) throw new Error(`app の main が ${local}、remote の main が ${remote}`)
})

Then('`docs` の `main` の先頭のコミットが変化しない', function (this: World) {
  const state = stateOf(this)
  const before = state.headsBefore.get('docs')
  const local = localHead(state, 'docs')
  if (local !== before) throw new Error(`docs の main が ${String(before)} から ${local} に変化した`)
})

Then(/^`\.pecot\/config\/hooks-config\.json` が、追跡していないファイルとして表示される$/u, function (this: World) {
  const { stdout } = stateOf(this)
  if (!stdout.split('\n').includes('?? .pecot/config/hooks-config.json')) throw new Error(`git status:\n${stdout}`)
})

Then(/^`\.pecot\/config\/hooks-config\.json\.sample` が表示されない$/u, function (this: World) {
  const { stdout } = stateOf(this)
  if (stdout.includes('hooks-config.json.sample')) throw new Error(`git status:\n${stdout}`)
})
