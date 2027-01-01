// `.pecotv` の下のドラフトを git の管理の対象から外すフックとツールの Scenario の step
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と step の状態は書き換える */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは Scenario の一時のディレクトリとフックの中 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { devNull, tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { drawioCreateTool, drawioCreateToolDefaultDependencies, handleDrawioCreate } from '../../../cli/src/mcp/tools/drawio-create.js'
import { drawioExportTool, handleDrawioExport } from '../../../cli/src/mcp/tools/drawio-export.js'
import { evidenceCreateTool } from '../../../cli/src/mcp/tools/evidence-create.js'
import { doubledDependencies } from './drawio-export.js'
import { CREATED_DATE, LOGIN_CAPTION, placeShot, SHOTS, TITLE } from './evidence-workbook.js'
import { connectInProcess } from './in-process-server.js'
import { doubledEnvironment, isSystem, respondGit } from './system-doubles.js'
import { invokeTool, resultOf, useCaller } from './tool-call.js'

const PLUGIN = path.resolve(import.meta.dirname, '../../..')
const INHERITED = /^(?:GIT_|CLAUDE_|PECOTV_|XDG_CONFIG_HOME$)/u
const EXACT_MATCHER = /^[\w\s,|-]*$/u
const IGNORE_FILE = path.join('.pecotv', '.gitignore')
const DIAGRAM_DRAFT = path.join('.pecotv', 'work', 'drawio', 'web-db.drawio')
const EVIDENCE_DRAFT = path.join('.pecotv', 'work', 'evidence', 'login.xlsx')
const EVIDENCE_SPEC = path.join('.pecotv', 'work', 'evidence', 'login-spec.json')
const CHANGED_IGNORE = 'tmp/\n'
const DIAGRAM_REQUEST = 'Web サーバーと DB の構成図を作成して'

interface HooksFile { readonly hooks: Readonly<Record<string, readonly HookGroup[]>> }
interface HookGroup { readonly matcher?: string, readonly hooks: readonly { readonly type: string, readonly command?: string }[] }
interface HookInput {
  readonly hook_event_name: string
  readonly tool_name?: string
  readonly command_name?: string
  readonly source?: string
  readonly [name: string]: unknown
}

interface State {
  readonly root: string
  repositories: readonly string[]
  // セッションを開始したディレクトリと、Claude の作業ディレクトリ
  projectDirectory: string
  workingDirectory: string
  output: string
  // エージェントがツールに渡す、図のドラフトか仕様 JSON
  draft: string
}

const states = new WeakMap<AssertWorld, State>()

function stateOf(world: AssertWorld): State {
  const found = states.get(world)
  if (found !== undefined) return found
  const prefix = path.join(tmpdir(), 'pecotv-draft-files-')
  const root = realpathSync(mkdtempSync(prefix))
  const created: State = { root, repositories: [], projectDirectory: root, workingDirectory: root, output: '', draft: '' }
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

// Scenario が 1 つだけ用意したリポジトリ
function repositoryOf(state: State): string {
  const [repository] = state.repositories
  assert.ok(repository !== undefined, 'Given でリポジトリを用意していません')
  return repository
}

function createDirectory(state: State, ...segments: readonly string[]): string {
  const directory = path.join(state.root, ...segments)
  mkdirSync(directory, { recursive: true })
  return directory
}

function createRepository(state: State, ...segments: readonly string[]): string {
  const repository = createDirectory(state, ...segments)
  git(state, repository, 'init', '--quiet', '--initial-branch=main')
  writeFileSync(path.join(repository, 'index.html'), '<title>acme</title>\n')
  git(state, repository, 'add', 'index.html')
  git(state, repository, 'commit', '--quiet', '-m', 'first')
  state.repositories = [...state.repositories, repository]
  return repository
}

function startSession(state: State, directory: string): void {
  state.projectDirectory = directory
  state.workingDirectory = directory
}

function sessionRepository(world: AssertWorld): string {
  const state = stateOf(world)
  const repository = createRepository(state, 'repository')
  startSession(state, repository)
  return repository
}

function write(directory: string, file: string, content: string): void {
  const target = path.join(directory, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, content)
}

function trackIgnoreFile(state: State, repository: string, content: string): void {
  write(repository, IGNORE_FILE, content)
  git(state, repository, 'add', '--force', IGNORE_FILE)
  git(state, repository, 'commit', '--quiet', '-m', 'track')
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

function runHooks(world: AssertWorld, event: HookInput): void {
  const state = stateOf(world)
  const input = JSON.stringify({ ...event, cwd: state.workingDirectory })
  const environment: NodeJS.ProcessEnv = { ...environmentOf(state), ...doubledEnvironment(world), CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PROJECT_DIR: state.projectDirectory }
  const commands = commandsFor(event)
  for (const command of commands) {
    const child = spawnSync('bash', ['-c', command], { cwd: state.projectDirectory, encoding: 'utf8', input, env: environment, timeout: 60_000 })
    world.attach(`$ ${command}\nexit: ${String(child.status)}\nstdout:\n${child.stdout}\nstderr:\n${child.stderr}`, { mediaType: 'text/plain', fileName: 'フックの出力' })
    assert.equal(child.status, 0, child.stderr)
    state.output += child.stdout
  }
}

// 利用者が、スラッシュコマンドで v-drawio を実行する
function expandPrompt(world: AssertWorld, command: string, request: string): void {
  runHooks(world, {
    hook_event_name: 'UserPromptExpansion',
    expansion_type: 'slash_command',
    command_name: 'pecot-v:v-drawio',
    command_args: request,
    command_source: 'plugin',
    prompt: [command, request].filter(text => text !== '').join(' '),
  })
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

Given('利用者が、リポジトリのルートで Claude Code を起動した', function (this: AssertWorld) {
  sessionRepository(this)
})

Given('Claude が、同じリポジトリの worktree に移動した', function (this: AssertWorld) {
  const state = stateOf(this)
  state.workingDirectory = path.join(state.root, 'worktree')
  git(state, repositoryOf(state), 'worktree', 'add', '--quiet', '-b', 'feature', state.workingDirectory)
})

Given('利用者が、リポジトリのサブディレクトリで Claude Code を起動した', function (this: AssertWorld) {
  const state = stateOf(this)
  startSession(state, createDirectory(state, 'repository', 'web'))
  if (!isSystem(this)) {
    createRepository(state, 'repository')
    return
  }
  const repository = createDirectory(state, 'repository')
  state.repositories = [repository]
  respondGit(this, { [`-C ${state.projectDirectory} rev-parse --show-toplevel`]: [{ stdout: `${repository}\n` }] })
})

Given('Claude が、Git リポジトリの外のディレクトリに移動した', function (this: AssertWorld) {
  const state = stateOf(this)
  state.workingDirectory = createDirectory(state, 'export')
  respondGit(this, { [`-C ${state.workingDirectory} rev-parse --show-toplevel`]: [{ status: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git\n' }] })
})

Given('リポジトリに、前に作成した図のドラフトがある', function (this: AssertWorld) {
  write(sessionRepository(this), DIAGRAM_DRAFT, '<mxfile/>\n')
})

Given('ブランチの切り替えで、`.pecotv\\/.gitignore` が削除された', function (this: AssertWorld) {
  const state = stateOf(this)
  const repository = repositoryOf(state)
  git(state, repository, 'switch', '--quiet', '-c', 'tracked')
  trackIgnoreFile(state, repository, '*\n')
  git(state, repository, 'switch', '--quiet', 'main')
  assertCreated(repository, false)
})

Given('利用者が、直下に 2 つのリポジトリがあるディレクトリで Claude Code を起動した', function (this: AssertWorld) {
  const state = stateOf(this)
  startSession(state, createDirectory(state, 'home-user'))
  for (const name of ['app', 'docs']) createRepository(state, 'home-user', name)
})

Given('利用者が、直下に Git リポジトリが無いディレクトリで Claude Code を起動した', function (this: AssertWorld) {
  const state = stateOf(this)
  startSession(state, createDirectory(state, 'home-user', 'notes'))
  mkdirSync(path.join(state.projectDirectory, 'drafts'))
})

Given('そのディレクトリは、Git リポジトリではない', function (this: AssertWorld) {
  assertCreated(stateOf(this).projectDirectory, false, '.git')
})

Given('利用者が変更した `.pecotv\\/.gitignore` を、git が追跡している', function (this: AssertWorld) {
  const repository = sessionRepository(this)
  trackIgnoreFile(stateOf(this), repository, CHANGED_IGNORE)
})

When('利用者が、v-drawio のスキルを実行する', function (this: AssertWorld) {
  expandPrompt(this, '/pecot-v:v-drawio', '')
})

When('利用者が、短い名前の `\\/v-drawio` で、図の作成を依頼する', function (this: AssertWorld) {
  expandPrompt(this, '/v-drawio', DIAGRAM_REQUEST)
})

When(/^Claude が、(v-drawio|v-evidence) のスキルを実行する$/u, function (this: AssertWorld, skill: string) {
  runHooks(this, { hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: `pecot-v:${skill}` } })
})

When('利用者が、そのリポジトリでセッションを開始する', function (this: AssertWorld) {
  runHooks(this, { hook_event_name: 'SessionStart', source: 'startup' })
})

Then('v-evidence が作成したエビデンスのドラフトが、worktree の `git status` に表示されない', function (this: AssertWorld) {
  const state = stateOf(this)
  write(state.workingDirectory, EVIDENCE_DRAFT, 'draft\n')
  assertUntrackedHidden(state, state.workingDirectory, EVIDENCE_DRAFT)
})

Then('v-drawio が作成した図のドラフトが、`git status` に表示されない', function (this: AssertWorld) {
  const state = stateOf(this)
  write(repositoryOf(state), DIAGRAM_DRAFT, 'draft\n')
  assertUntrackedHidden(state, repositoryOf(state), DIAGRAM_DRAFT)
})

Then('前に作成した図のドラフトが、`git status` に表示されない', function (this: AssertWorld) {
  const state = stateOf(this)
  assertUntrackedHidden(state, repositoryOf(state), DIAGRAM_DRAFT)
})

Then(/^`\.pecotv\/\.gitignore` の(?:コミット|修正)は案内されない$/u, function (this: AssertWorld) {
  assert.doesNotMatch(stateOf(this).output, /\.pecotv\/\.gitignore/u)
})

Then('リポジトリのルートに `.pecotv\\/.gitignore` が作成される', function (this: AssertWorld) {
  assertCreated(repositoryOf(stateOf(this)), true)
})

Then('両方のリポジトリに `.pecotv\\/.gitignore` が作成される', function (this: AssertWorld) {
  const { repositories } = stateOf(this)
  assert.equal(repositories.length, 2)
  for (const repository of repositories) assertCreated(repository, true)
})

Then('`.pecotv` に、README.md と CHANGELOG.md は作成されない', function (this: AssertWorld) {
  const repository = repositoryOf(stateOf(this))
  for (const name of ['README.md', 'CHANGELOG.md']) assertCreated(repository, false, path.join('.pecotv', name))
})

Then('Claude Code を起動したディレクトリに、`.pecotv` のディレクトリは作成されない', function (this: AssertWorld) {
  assertCreated(stateOf(this).projectDirectory, false, '.pecotv')
})

Then('Claude Code を起動したディレクトリに、`.pecotv\\/.gitignore` は作成されない', function (this: AssertWorld) {
  assertCreated(stateOf(this).projectDirectory, false)
})

Then('`.pecotv\\/.gitignore` の内容は変わらない', function (this: AssertWorld) {
  const file = path.join(repositoryOf(stateOf(this)), IGNORE_FILE)
  assert.equal(readFileSync(file, 'utf8'), CHANGED_IGNORE)
})

// ---- ツールが作成するファイル ----

// Chromium で描画する PNG・SVG・PDF だけをテストダブルに替える。ほかのファイルの読み書きは実物を使う
function serveTools(world: AssertWorld): void {
  const create = drawioCreateToolDefaultDependencies()
  const exported = doubledDependencies()
  useCaller(world, async (name, input) => {
    const client = await connectInProcess(world, [
      {
        ...drawioCreateTool,
        handler: (arguments_, call, context) => handleDrawioCreate(arguments_, call, context, {
          chromium: exported.chromium,
          url: {
            ...create.url,
            capturePng: async (_xml, outputPath) => {
              await writeFile(outputPath, 'PNG')
              return []
            },
          },
        }),
      },
      { ...drawioExportTool, handler: (arguments_, call, context) => handleDrawioExport(arguments_, call, context, exported) },
    ])
    return await client.callTool({ name, arguments: { ...input } })
  })
}

function placeDraft(world: AssertWorld, directory: string, file: string, content: string): void {
  write(directory, file, content)
  stateOf(world).draft = path.join(directory, file)
  serveTools(world)
}

function draftSibling(world: AssertWorld, extension: string): string {
  const { dir, name } = path.parse(stateOf(world).draft)
  return path.join(dir, `${name}${extension}`)
}

async function writeFromDraft(world: AssertWorld, tool: string, extension: string): Promise<void> {
  await invokeTool(world, tool, { input_path: stateOf(world).draft, out_path: draftSibling(world, extension) })
}

const DIAGRAM_XML = '<mxfile><diagram name="web-db"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
  + '<mxCell id="web" value="Web" style="rounded=1;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="240" height="80" as="geometry"/></mxCell>'
  + '</root></mxGraphModel></diagram></mxfile>\n'

Given('Git リポジトリに、`.pecotv\\/.gitignore` が無い', function (this: AssertWorld) {
  assertCreated(sessionRepository(this), false)
})

Given('Git リポジトリのサブディレクトリ `web` に、`.pecotv\\/.gitignore` が無い', function (this: AssertWorld) {
  assertCreated(path.join(sessionRepository(this), 'web'), false)
})

Given('Git リポジトリの `.pecotv\\/work\\/drawio` に、図のドラフトがある', function (this: AssertWorld) {
  placeDraft(this, repositoryOf(stateOf(this)), DIAGRAM_DRAFT, DIAGRAM_XML)
})

Given('`web` の `.pecotv\\/work\\/drawio` に、図のドラフトがある', function (this: AssertWorld) {
  const repository = repositoryOf(stateOf(this))
  placeDraft(this, path.join(repository, 'web'), DIAGRAM_DRAFT, DIAGRAM_XML)
})

Given('Git リポジトリの `.pecotv\\/work\\/evidence` に、エビデンスの仕様 JSON がある', function (this: AssertWorld) {
  const [shot] = SHOTS
  assert.ok(shot !== undefined)
  const spec = { title: TITLE, createdDate: CREATED_DATE, items: [{ imagePath: placeShot(this, shot), caption: LOGIN_CAPTION }] }
  placeDraft(this, repositoryOf(stateOf(this)), EVIDENCE_SPEC, JSON.stringify(spec))
})

When('エージェントが、図のドラフトを、同じディレクトリの HTML と PNG に変換する', async function (this: AssertWorld) {
  await writeFromDraft(this, drawioCreateTool.name, '.html')
})

When('エージェントが、図のドラフトを、同じディレクトリの SVG と PDF に書き出す', async function (this: AssertWorld) {
  await writeFromDraft(this, drawioExportTool.name, '.svg')
})

When('エージェントが、スクリーンショットを、同じディレクトリの xlsx にまとめる', async function (this: AssertWorld) {
  await writeFromDraft(this, evidenceCreateTool.name, '.xlsx')
})

function assertDraftsHidden(world: AssertWorld, extensions: readonly string[]): void {
  const state = stateOf(world)
  const repository = repositoryOf(state)
  const files = [state.draft, ...extensions.map(extension => draftSibling(world, extension))]
  const status = git(state, repository, 'status', '--porcelain', '--untracked-files=all')
  world.attach(status, { mediaType: 'text/plain', fileName: 'git status の出力' })
  assert.deepEqual(
    { missing: files.filter(file => !existsSync(file)), shown: status.split('\n').filter(line => line.includes('.pecotv')) },
    { missing: [], shown: [] },
    JSON.stringify(resultOf(world)),
  )
}

Then('図のドラフト・HTML・PNG が、`git status` に表示されない', function (this: AssertWorld) {
  assertDraftsHidden(this, ['.html', '.png'])
})

Then('図のドラフト・SVG・PDF が、`git status` に表示されない', function (this: AssertWorld) {
  assertDraftsHidden(this, ['.svg', '.pdf'])
})

Then('仕様 JSON と xlsx が、`git status` に表示されない', function (this: AssertWorld) {
  assertDraftsHidden(this, ['.xlsx'])
})

After(function (this: AssertWorld) {
  const state = states.get(this)
  if (state !== undefined) rmSync(state.root, { recursive: true, force: true })
})
