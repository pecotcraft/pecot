/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリと actions/ の下だけを読み書きする */
// 開発者向けのコマンド（libs/actions/bin/）を、リポジトリと同じ配置の一時ディレクトリで実行して確認する step
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { DEFAULT_API_VERSION } from '@pecot/workflow-core/infra/github/client.js'
import { startFakeGithub } from '../../../../workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub } from '../../../../workflow-core/tests/_helpers/fake-github/server.js'
import { createTree, repositoryFile, runCommand, schemaStubOption, workflowsOf } from '../../support/developer-tree.js'
import type { CommandResult } from '../../support/developer-tree.js'

const TEMPLATES = 'actions/workflows'
const COPIES = 'plugins/pecot-workflow/cli/workflows'
const SURFACE = z.looseObject({ sources: z.looseObject({ rest_api_version: z.string() }), items: z.array(z.string()) })
const LIST_PLACEHOLDER = '<一覧のファイル>'
const CHANGE = '# 開発者の変更\n'

interface SchemaStub {
  status: number
  createIssueFields: string[]
}

interface DeveloperState {
  tree: string | undefined
  result: CommandResult | undefined
  schema: SchemaStub
  // 「変更されない」を確認するファイルの、When の前の内容
  before: Map<string, string | undefined>
  // pecot の action の uses の行の、When の前の内容
  pinnedLine: string | undefined
  github: FakeGithub | undefined
  cleanups: (() => void)[]
}

const STATES = new WeakMap<World, DeveloperState>()

function stateOf(world: World): DeveloperState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: DeveloperState = {
    tree: undefined,
    result: undefined,
    schema: { status: 200, createIssueFields: ['repositoryId', 'title'] },
    before: new Map(),
    pinnedLine: undefined,
    github: undefined,
    cleanups: [],
  }
  STATES.set(world, created)
  return created
}

function treeOf(world: World): string {
  const state = stateOf(world)
  if (state.tree === undefined) {
    const tree = createTree()
    state.tree = tree
    state.cleanups.push(() => {
      rmSync(tree, { recursive: true, force: true })
    })
  }
  return state.tree
}

function fileOf(world: World, relative: string): string {
  return path.join(treeOf(world), relative)
}

function listFileOf(world: World): string {
  return fileOf(world, 'github-issue-surface.json')
}

function readIfExists(file: string): string | undefined {
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

function surfaceOf(world: World): z.infer<typeof SURFACE> {
  const content: unknown = JSON.parse(readFileSync(listFileOf(world), 'utf8'))
  return SURFACE.parse(content)
}

function resultOf(world: World): CommandResult {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('コマンドをまだ実行していません')
  return result
}

// バージョンごとに決まる 40 桁の SHA。実物の SHA は使用しない
function pinOf(version: string): string {
  return `${createHash('sha1').update(version).digest('hex')} # v${version}`
}

function usesLinesOf(file: string, action: string): string[] {
  return readFileSync(file, 'utf8').split('\n').filter(line => line.trim().replace(/^- /v, '').startsWith(`uses: ${action}@`))
}

// file の action の uses の行を、行ごとに versions のバージョンに書き換える。versions より行が多いと、残りの行は最後のバージョンにする
function setPins(file: string, action: string, versions: readonly string[]): void {
  let index = 0
  const lines = readFileSync(file, 'utf8').split('\n').map((line) => {
    const prefix = line.slice(0, line.indexOf('uses: '))
    if (!line.trim().replace(/^- /v, '').startsWith(`uses: ${action}@`)) return line
    const version = versions[Math.min(index, versions.length - 1)] ?? ''
    index += 1
    return `${prefix}uses: ${action}@${pinOf(version)}`
  })
  if (index < versions.length) throw new Error(`${file} に、${action} の uses の行が ${String(versions.length)} つありません`)
  writeFileSync(file, lines.join('\n'))
}

function writeSchemaStub(world: World): string {
  const { schema } = stateOf(world)
  const sdl = [
    'type Issue { id: ID! }',
    `input CreateIssueInput { ${schema.createIssueFields.map(field => `${field}: String`).join(' ')} }`,
    'type Mutation { noop: Issue }',
  ].join('\n')
  const openapi = JSON.stringify({ paths: { '/repos/{owner}/{repo}/issues': { post: { requestBody: { content: { 'application/json': { schema: { properties: { title: {} } } } } } } } } })
  const file = fileOf(world, 'schema-stub.json')
  writeFileSync(file, JSON.stringify({ status: schema.status, sdl, openapi }))
  return file
}

function run(world: World, line: string): CommandResult {
  const command = line.trim().split(LIST_PLACEHOLDER).join(listFileOf(world))
  const result = runCommand(treeOf(world), command, writeSchemaStub(world))
  world.attach(result.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
  return result
}

function snapshot(world: World, relative: string): void {
  stateOf(world).before.set(relative, readIfExists(fileOf(world, relative)))
}

function snapshotCopies(world: World): void {
  const copies = workflowsOf(fileOf(world, COPIES))
  for (const name of copies.keys()) snapshot(world, path.join(COPIES, name))
}

After({ name: '開発者向けのコマンドの一時ディレクトリを片付ける' }, async function (this: World) {
  const state = STATES.get(this)
  const cleanups = state?.cleanups ?? []
  for (const cleanup of cleanups) cleanup()
  await state?.github?.close()
})

Given(/^Dependabot が、`(\.github\/workflows\/\S+)` の `(\S+)` を v(\S+) に更新している$/, function (this: World, file: string, action: string, version: string) {
  setPins(fileOf(this, file), action, [version])
})

Given(/^`actions\/workflows\/(\S+)` と、pecot-workflow が利用者に配布する写しの `(\S+)` は、v(\S+) のまま残っている$/, function (this: World, name: string, action: string, version: string) {
  setPins(fileOf(this, path.join(TEMPLATES, name)), action, [version])
  setPins(fileOf(this, path.join(COPIES, name)), action, [version])
})

Given(/^`(libs\/\S+)` の `(\S+)` は、v(\S+) のまま残っている$/, function (this: World, file: string, action: string, version: string) {
  setPins(fileOf(this, file), action, [version])
})

Given(/^`(\S+)` は、pecot の action を `(\S+)` で指定している$/, function (this: World, file: string, uses: string) {
  if (!readFileSync(fileOf(this, file), 'utf8').includes(`uses: ${uses}\n`)) throw new Error(`${file} に、uses: ${uses} の行がありません`)
})

Given(/^`(\S+)` の `(pecotcraft\/pecot\/actions\/\S+)` が、リリースのタグで指定されている$/, function (this: World, file: string, action: string) {
  const [line] = usesLinesOf(fileOf(this, file), action)
  if (line === undefined || !/@pecot-actions\/v\d+\.\d+\.\d+$/v.test(line)) throw new Error(`${file} の ${action} が、リリースのタグで指定されていません: ${line ?? ''}`)
  stateOf(this).pinnedLine = line
})

Given(/^`(\S+)` に、`(\S+)` の v(\S+) の行と v(\S+) の行がある$/, function (this: World, file: string, action: string, first: string, second: string) {
  setPins(fileOf(this, file), action, [first, second])
})

Given('GitHub のスキーマの Issue の作成の入力に、項目 `{word}` がある', function (this: World, field: string) {
  stateOf(this).schema.createIssueFields.push(field)
})

Given('開発者が、今の GitHub のスキーマから一覧を作成している', function (this: World) {
  const result = run(this, `pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out ${LIST_PLACEHOLDER}`)
  if (result.status !== 0) throw new Error(`一覧を作成できません: ${result.output}`)
})

Given('GitHub のスキーマは、一覧を作成した時点から変更されていない', function (this: World) {
  if (!existsSync(listFileOf(this))) throw new Error('一覧をまだ作成していません')
})

Given('定期の確認が作成した Tracker の Issue のうち、開いているものは無い', function (this: World) {
  stateOf(this)
})

Given('pecot の action が REST に送信するバージョンは、`{word}` になっている', function (this: World, version: string) {
  stateOf(this)
  if (DEFAULT_API_VERSION !== version) throw new Error(`pecot の action が REST に送信するバージョンは ${DEFAULT_API_VERSION} です`)
})

Given('GitHub のスキーマの取得先が、{int} を返す', function (this: World, status: number) {
  stateOf(this).schema.status = status
  writeFileSync(listFileOf(this), '{"items": []}\n')
  snapshot(this, path.basename(listFileOf(this)))
})

Given(/^`actions\/workflows\/` のワークフローと、pecot-workflow が利用者に配布する写しが異なっている$/, function (this: World) {
  appendFileSync(fileOf(this, path.join(TEMPLATES, 'pecot-review.yml')), CHANGE)
  snapshotCopies(this)
})

Given(/^`((?:plugins|libs)\/\S+)` がある$/, function (this: World, file: string) {
  if (!existsSync(fileOf(this, file))) throw new Error(`${file} がありません`)
  snapshot(this, file)
})

Given(/^開発者が `actions\/workflows\/(\S+)` を変更している$/, function (this: World, name: string) {
  appendFileSync(fileOf(this, path.join(TEMPLATES, name)), CHANGE)
})

Given(/^pecot-workflow が利用者に配布する写しの `(\S+)` は、変更の前のまま残っている$/, function (this: World, name: string) {
  const relative = path.join(COPIES, name)
  if (readFileSync(fileOf(this, relative), 'utf8') !== readFileSync(repositoryFile(relative), 'utf8')) throw new Error(`${relative} が変更されています`)
})

Given(/^pecot-workflow が利用者に配布する写しとして、`actions\/workflows\/` と対応しない `(\S+)` がある$/, function (this: World, name: string) {
  writeFileSync(fileOf(this, path.join(COPIES, name)), 'name: old\n')
})

Given(/^開発者が `(pnpm --dir libs\/actions .+ --write)` を実行している$/, function (this: World, line: string) {
  const result = run(this, line)
  if (result.status !== 0) throw new Error(`${line} が終了コード ${String(result.status)} で終了しました: ${result.output}`)
})

Given(/^開発者が `actions\/(\S+)\/action\.yml` の入力 `(\S+)` の説明を変更している$/, function (this: World, action: string, input: string) {
  const file = fileOf(this, path.join('actions', action, 'action.yml'))
  const lines = readFileSync(file, 'utf8').split('\n')
  const at = lines.findIndex(line => line.trim() === `${input}:`)
  const description = lines[at + 1] ?? ''
  if (at === -1 || !description.trim().startsWith('description: ')) throw new Error(`${action} の action.yml に、入力 ${input} の説明がありません`)
  lines[at + 1] = `${description.slice(0, description.indexOf('description: '))}description: Changed by the developer`
  writeFileSync(file, lines.join('\n'))
})

Given(/^`(libs\/actions\/interface\/generated\.json)` は、変更の前のまま残っている$/, function (this: World, file: string) {
  if (readFileSync(fileOf(this, file), 'utf8') !== readFileSync(repositoryFile(file), 'utf8')) throw new Error(`${file} が変更されています`)
})

When(/^`dependabot-commit\.yml` が `.+` を実行する$/, function (this: World, line: string) {
  stateOf(this).result = run(this, line)
})

// lint-dist は、lint-distribution.ts の step が一時の Git リポジトリで実行する
When(/^開発者が `(?!pnpm exec nx run pecot-actions:lint-dist`).+` を実行する$/, function (this: World, line: string) {
  stateOf(this).result = run(this, line)
})

When('`issue-surface-drift.yml` が、GitHub のスキーマを一覧と比べる', async function (this: World, inputs: string) {
  if (!inputs.includes('source: issue-surface')) throw new Error(`定期の確認の入力が、source: issue-surface ではありません: ${inputs}`)
  const state = stateOf(this)
  const workspace = mkdtempSync(path.join(os.tmpdir(), 'pecot-issue-surface-drift-'))
  state.cleanups.push(() => {
    rmSync(workspace, { recursive: true, force: true })
  })
  // runner の checkout の代わり。action は、ボードの設定のある git のリポジトリの中で動く
  execFileSync('git', ['-C', workspace, 'init', '-q', '-b', 'main'], { stdio: 'ignore' })
  const fields = { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } } }
  const config = { host: 'github.com', owner: 'acme', project: { number: 1, id: 'PVT_1', board_url: 'https://github.com/users/acme/projects/1', fields }, repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }] }
  mkdirSync(path.join(workspace, '.pecot/config/projects'), { recursive: true })
  writeFileSync(path.join(workspace, '.pecot/config/projects/github.com_acme_board_acme.json'), `${JSON.stringify(config)}\n`)
  // 開いた Tracker の無い、Issue の一覧の応答
  const github = await startFakeGithub([{ match: { method: 'GET', path: '/repos/acme/demo/issues' }, respond: { status: 200, body: [] }, times: 1 }])
  state.github = github
  const environment: Record<string, string | undefined> = {
    'PATH': process.env['PATH'],
    'HOME': workspace,
    'GITHUB_REPOSITORY': 'acme/demo',
    'GITHUB_SERVER_URL': 'https://github.com',
    'GITHUB_WORKSPACE': workspace,
    'PECOT_GITHUB_API_URL': github.url,
    'INPUT_TOKEN': 'ghs_test-token',
    'INPUT_SOURCE': 'issue-surface',
    'INPUT_SURFACE-FILE': listFileOf(this),
    'INPUT_DRY-RUN': 'false',
    'NODE_OPTIONS': schemaStubOption(writeSchemaStub(this)),
  }
  state.result = await new Promise<CommandResult>((resolve) => {
    execFile(process.execPath, [repositoryFile('actions/tracker-sync/dist/index.mjs')], { env: environment, cwd: workspace }, (error, stdout, stderr) => {
      resolve({ output: `${stdout}${stderr}`, status: typeof error?.code === 'number' ? error.code : (error === null ? 0 : 1) })
    })
  })
  this.attach(state.result.output, { mediaType: 'text/plain', fileName: 'tracker-sync の action の出力' })
})

Then(/^`((?:actions|libs)\/\S+)` の `(\S+)` が v(\S+) になる$/, function (this: World, file: string, action: string, version: string) {
  const lines = usesLinesOf(fileOf(this, file), action)
  if (lines.length === 0 || lines.some(line => !line.endsWith(`@${pinOf(version)}`))) throw new Error(`${file} の ${action} が v${version} ではありません: ${lines.join(' / ')}`)
})

Then(/^pecot-workflow が利用者に配布する写しの `(\S+)` の `(\S+)` が v(\S+) になる$/, function (this: World, name: string, action: string, version: string) {
  const lines = usesLinesOf(fileOf(this, path.join(COPIES, name)), action)
  if (lines.length === 0 || lines.some(line => !line.endsWith(`@${pinOf(version)}`))) throw new Error(`写しの ${name} の ${action} が v${version} ではありません: ${lines.join(' / ')}`)
})

Then(/^`(\S+)` の `(pecotcraft\/pecot\/actions\/\S+)` は、リリースのタグのまま変更されない$/, function (this: World, file: string, action: string) {
  const [line] = usesLinesOf(fileOf(this, file), action)
  if (line === undefined || line !== stateOf(this).pinnedLine) throw new Error(`${file} の ${action} の行が変更されています: ${line ?? ''}`)
})

Then(/^`([^`]+)` と表示される$/, function (this: World, text: string) {
  const { output } = resultOf(this)
  if (!output.includes(text)) throw new Error(`出力に ${text} がありません: ${output}`)
})

Then('コマンドが終了コード {int} で終了する', function (this: World, code: number) {
  const { status, output } = resultOf(this)
  if (status !== code) throw new Error(`コマンドが終了コード ${String(status)} で終了しました: ${output}`)
})

Then('コマンドが 0 以外の終了コードで終了する', function (this: World) {
  const { status, output } = resultOf(this)
  if (status === 0) throw new Error(`コマンドが終了コード 0 で終了しました: ${output}`)
})

Then('一覧のファイルに、`{word}` の項目が含まれる', function (this: World, field: string) {
  const { items } = surfaceOf(this)
  if (!items.includes(`graphql:CreateIssueInput.${field}`)) throw new Error(`一覧に ${field} の項目がありません: ${items.join(', ')}`)
})

Then('`wrote: <一覧のファイル>` と項目の件数が表示される', function (this: World) {
  const { output } = resultOf(this)
  const { items } = surfaceOf(this)
  const line = `wrote: ${listFileOf(this)} (${String(items.length)} items)`
  if (!output.split('\n').includes(line)) throw new Error(`出力に ${line} の行がありません: ${output}`)
})

Then('差が無いと判定され、Tracker の Issue は作成されない', function (this: World) {
  const { status, output } = resultOf(this)
  if (status !== 0) throw new Error(`tracker-sync の action が終了コード ${String(status)} で終了しました: ${output}`)
  const requests = stateOf(this).github?.requests() ?? []
  const lists = requests.filter(request => request.type === 'rest' && request.method === 'GET')
  const writes = requests.filter(request => !(request.type === 'rest' && request.method === 'GET'))
  if (lists.length !== 1 || writes.length > 0) throw new Error(`GitHub が受けた要求は、Issue の一覧の 1 件だけではありません: ${JSON.stringify(requests)}`)
})

Then('一覧のファイルの `rest_api_version` が `{word}` になる', function (this: World, version: string) {
  const { sources } = surfaceOf(this)
  if (sources.rest_api_version !== version) throw new Error(`一覧の rest_api_version は ${sources.rest_api_version} です`)
})

function assertUnchanged(world: World, relative: string): void {
  const { before } = stateOf(world)
  // Given で記録していないファイルは、Given が変更していないので、リポジトリのファイルと比べる
  const expected = before.has(relative) ? before.get(relative) : readIfExists(repositoryFile(relative))
  if (readIfExists(fileOf(world, relative)) !== expected) throw new Error(`${relative} が変更されています`)
}

Then('一覧のファイルは変更されない', function (this: World) {
  assertUnchanged(this, path.basename(listFileOf(this)))
})

Then('写しは変更されない', function (this: World) {
  const names: string[] = []
  for (const relative of stateOf(this).before.keys()) {
    if (relative.startsWith(COPIES)) names.push(relative)
  }
  if (names.length === 0) throw new Error('写しの、コマンドの前の内容を記録していません')
  for (const relative of names) assertUnchanged(this, relative)
})

Then(/^`((?:plugins|libs|actions)\/\S+)` は変更されない$/, function (this: World, file: string) {
  assertUnchanged(this, file)
})

Then(/^`lint-(?:workflows|interface)` が(失敗|成功)する$/, function (this: World, outcome: string) {
  const { status, output } = resultOf(this)
  if ((status === 0) !== (outcome === '成功')) throw new Error(`終了コード ${String(status)} で終了しました: ${output}`)
})

Then(/^`([^`]+)` と `([^`]+)` が表示される$/, function (this: World, first: string, second: string) {
  const { output } = resultOf(this)
  for (const text of [first, second]) {
    if (!output.includes(text)) throw new Error(`出力に ${text} がありません: ${output}`)
  }
})

Then(/^`([^`]+)` が表示される$/, function (this: World, text: string) {
  const { output } = resultOf(this)
  if (!output.includes(text)) throw new Error(`出力に ${text} がありません: ${output}`)
})

Then(/^写しの `(\S+)` が削除されている$/, function (this: World, name: string) {
  if (existsSync(fileOf(this, path.join(COPIES, name)))) throw new Error(`写しの ${name} が残っています`)
})
