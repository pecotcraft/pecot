// project_activate と project_list の Scenario のボード・設定ファイルと、呼び出し・確認
/* eslint-disable security/detect-non-literal-fs-filename -- 読み書きするのは Scenario の一時ディレクトリの下だけ */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { compareStrings } from '../../../../../libs/workflow-core/src/domain/python-format.js'

import { callTools, projectDirectory, PROJECTS, stateOf, useFakeGit, writeTree } from './common-tools-world.js'

const COLUMNS = ['Backlog', 'Pending', 'Blocked', 'Ready', 'Active', 'In Review', 'Archived']
const REQUIRED = COLUMNS.filter(name => name !== 'Blocked')
const TEAM_BOARD = 'team-board.json'
const BOARD_CONFIG = 'github.com_acme_1.json'
const DEMO = { owner: 'acme', name: 'demo' }

interface Board {
  readonly host: string
  readonly owner: string
  readonly number: number
  /**
  pecot-status の選択肢の名前と ID。欄が無いボードは undefined
  */
  readonly columns: ReadonlyMap<string, string> | undefined
  readonly labels: ReadonlyMap<string, string>
  readonly hasNextFields: boolean
}

type BoardChanges = Partial<Board>

function idsOf(names: readonly string[], prefix: string): ReadonlyMap<string, string> {
  return new Map(names.map(name => [name, `${prefix}-${keyOf(name)}`]))
}

function keyOf(name: string): string {
  return name.toLowerCase().replaceAll(' ', '_')
}

const ALL_COLUMNS = idsOf(COLUMNS, 'column')
const WITHOUT_BLOCKED = idsOf(REQUIRED, 'column')
const WITHOUT_READY = new Map([...ALL_COLUMNS].filter(([name]) => name !== 'Ready'))
const RECREATED_READY = new Map([...ALL_COLUMNS, ['Ready', 'recreated-ready']])
const LABELS = idsOf(['Todo', 'Needs Attention'], 'label')

function boardOf(changes: BoardChanges = {}): Board {
  return { host: 'github.com', owner: 'acme', number: 1, columns: ALL_COLUMNS, labels: LABELS, hasNextFields: false, ...changes }
}

// World ごとの、When が読み取るボード。Given が無ければ、すべての列がある acme の #1
const BOARDS = new WeakMap<World, Board>()
const BEFORE = new WeakMap<World, Readonly<Record<string, string>>>()

function currentBoard(world: World): Board {
  return BOARDS.get(world) ?? boardOf()
}

// 公式の MCP の読み取りの結果

function selectField(id: number, name: string, options: ReadonlyMap<string, string>): Record<string, unknown> {
  return { id, node_id: `FIELD_${name}`, name, data_type: 'single_select', options: [...options].map(([label, optionId]) => ({ id: optionId, name: { raw: label } })) }
}

function projectRead(board: Board): Record<string, unknown> {
  const owner = { login: board.owner, profile_url: `https://${board.host}/${board.owner}` }
  return { project: { id: board.number, node_id: `BOARD_${board.owner}_${String(board.number)}`, number: board.number, title: 'board', owner } }
}

function fieldsRead(board: Board): Record<string, unknown> {
  const fields = [
    ...board.columns === undefined ? [] : [selectField(11, 'pecot-status', board.columns)],
    selectField(12, 'Status', board.labels),
  ]
  return { fields: { fields, pageInfo: { hasNextPage: board.hasNextFields } } }
}

// 設定ファイル

function fieldConfig(name: string, options: ReadonlyMap<string, string>): Record<string, unknown> {
  return { id: `FIELD_${name}`, options: Object.fromEntries([...options].map(([label, id]) => [keyOf(label), id])) }
}

// project_activate が保存する形と同じ文字列
function configText(board: Board, extra: Readonly<Record<string, unknown>> = {}): string {
  const config = {
    host: board.host,
    owner: board.owner,
    project: {
      number: board.number,
      id: `BOARD_${board.owner}_${String(board.number)}`,
      fields: { workflow: fieldConfig('pecot-status', board.columns ?? new Map()), status: fieldConfig('Status', board.labels) },
    },
    repositories: [],
    ...extra,
  }
  return `${JSON.stringify(config, undefined, 2)}\n`
}

function prepare(world: World, files: Readonly<Record<string, string>>): void {
  projectDirectory(world, Object.fromEntries(Object.entries(files).map(([name, text]) => [`${PROJECTS}/${name}`, text])))
}

function configsOf(world: World): Record<string, string> {
  const directory = path.join(stateOf(world).project, PROJECTS)
  const names = existsSync(directory) ? readdirSync(directory).filter(name => name.endsWith('.json')).toSorted(compareStrings) : []
  return Object.fromEntries(names.map(name => [name, readFileSync(path.join(directory, name), 'utf8')]))
}

const OPTIONS = z.looseObject({ options: z.record(z.string(), z.string()) })
const FIELDS = z.looseObject({ workflow: OPTIONS, status: OPTIONS.optional() })
const REPOSITORY = z.looseObject({ owner: z.string(), name: z.string() })
const CONFIG = z.looseObject({
  project: z.looseObject({ fields: FIELDS }),
  repositories: z.array(REPOSITORY),
  aggregation_repo: z.string().optional(),
})

// 成功した呼び出しが保存した、ボード #1 の設定ファイル
function savedConfig(world: World): z.infer<typeof CONFIG> {
  succeeded(world)
  const text = new Map(Object.entries(configsOf(world))).get(BOARD_CONFIG)
  assert.ok(text !== undefined, `${BOARD_CONFIG} が無い`)
  return CONFIG.parse(JSON.parse(text))
}

function optionsOf(names: readonly string[], ids: ReadonlyMap<string, string> | undefined): Record<string, string | undefined> {
  return Object.fromEntries(names.map(name => [keyOf(name), ids?.get(name)]))
}

// ボードの前提

Given('`acme` のボードの `pecot-status` に、`Blocked` を含む 7 つの列がある', function (this: World) {
  BOARDS.set(this, boardOf())
})

Given('`acme` のボードの `pecot-status` に、`Blocked` 以外の 6 つの列がある', function (this: World) {
  BOARDS.set(this, boardOf({ columns: WITHOUT_BLOCKED }))
})

Given('`acme` のボードの `Status` に、`Needs Attention` の選択肢がある', function (this: World) {
  BOARDS.set(this, boardOf())
})

Given('`acme` のボードの `pecot-status` に、`Ready` の列が無い', function (this: World) {
  BOARDS.set(this, boardOf({ columns: WITHOUT_READY }))
})

Given('`acme` のボードに、`pecot-status` のフィールドが無い', function (this: World) {
  BOARDS.set(this, boardOf({ columns: undefined }))
})

Given('`acme` のボードのフィールドの一覧が、2 ページある', function (this: World) {
  BOARDS.set(this, boardOf({ hasNextFields: true }))
})

Given('利用者が、ボードの `Ready` の列を削除して、同じ名前で作成し直した', function (this: World) {
  BOARDS.set(this, boardOf({ columns: RECREATED_READY }))
})

// 2 つ以上のボードを使用する Scenario は、When の文が、指定するボードと読み取るボードを決める
Given('`acme` に、ボード `#1` と `#3` がある', function (this: World) {
  BOARDS.set(this, boardOf())
})

Given('`acme` と `other` に、同じ番号のボードがある', function (this: World) {
  BOARDS.set(this, boardOf())
})

Given('`ghes.example.com` と `github.com` の `acme` に、同じ番号のボードがある', function (this: World) {
  BOARDS.set(this, boardOf())
})

// 設定ファイルの前提

Given(/^リポジトリに、(?:ボードの設定ファイル|`acme` のボードの設定ファイル|今のボードと同じ内容の設定ファイル)がある$/u, function (this: World) {
  prepare(this, { [BOARD_CONFIG]: configText(boardOf()) })
})

Given('リポジトリに、ボード `#1` と `#2` の設定ファイルがある', function (this: World) {
  prepare(this, { [BOARD_CONFIG]: configText(boardOf()), 'github.com_acme_2.json': configText(boardOf({ number: 2 })) })
})

Given(/^ボード `#(\d)` のプロジェクトがアクティブになっている$/u, function (this: World, number: string) {
  writeTree(stateOf(this).project, { [`${PROJECTS}/.active`]: `${configFileOf(number)}\n` })
})

Given('リポジトリに、設定ファイル `github.com_acme_1` だけがある', function (this: World) {
  prepare(this, { [BOARD_CONFIG]: configText(boardOf()) })
})

Given('ボードの設定ファイルに、`acme\\/demo` と、その開発ブランチの `develop` が登録されている', function (this: World) {
  prepare(this, { [BOARD_CONFIG]: configText(boardOf(), { repositories: [{ ...DEMO, develop_branch: 'develop' }] }) })
})

Given('ボードの設定ファイルに、Epic を作成するリポジトリとして `acme\\/roadmap` が登録されている', function (this: World) {
  prepare(this, { [BOARD_CONFIG]: configText(boardOf(), { aggregation_repo: 'acme/roadmap' }) })
})

Given('ボードの設定ファイルの JSON が、途中で終わっている', function (this: World) {
  prepare(this, { [BOARD_CONFIG]: configText(boardOf()).slice(0, 40) })
})

Given(/^(?:リポジトリに、設定ファイル `team-board\.json` だけがある|ボード `#1` の設定ファイルが、`team-board\.json` だけになっている)$/u, function (this: World) {
  prepare(this, { [TEAM_BOARD]: configText(boardOf()) })
})

Given('`team-board.json` の JSON が、途中で終わっている', function (this: World) {
  writeTree(stateOf(this).project, { [`${PROJECTS}/${TEAM_BOARD}`]: configText(boardOf()).slice(0, 40) })
})

Given('`team-board.json` に、`acme\\/demo` が登録されている', function (this: World) {
  writeTree(stateOf(this).project, { [`${PROJECTS}/${TEAM_BOARD}`]: configText(boardOf(), { repositories: [DEMO] }) })
})

Given('ボード `#1` の設定ファイルが、`team-board.json` と `github.com_acme_1.json` の 2 つある', function (this: World) {
  prepare(this, { [TEAM_BOARD]: configText(boardOf(), { repositories: [DEMO] }), [BOARD_CONFIG]: configText(boardOf()) })
})

// 2 つ以上のボードの設定ファイルを、1 つずつ足す前提

function configFileOf(number: string): string {
  return `github.com_acme_${number}.json`
}

function addConfig(world: World, number: string, text: string): void {
  if (stateOf(world).project === '') projectDirectory(world)
  writeTree(stateOf(world).project, { [`${PROJECTS}/${configFileOf(number)}`]: text })
}

interface Settings {
  readonly repositories?: readonly Readonly<Record<string, unknown>>[]
  readonly aggregation_repo?: string
}

function configWith(number: string, settings: Settings = {}): string {
  return configText(boardOf({ number: Number(number) }), { ...settings })
}

function registering(slug: string): Settings {
  const [owner, name] = slug.split('/', 2)
  return { repositories: [{ owner, name, develop_branch: 'main' }] }
}

function settingsOf(world: World, number: string): z.infer<typeof CONFIG> | undefined {
  if (stateOf(world).project === '') return undefined
  const files = new Map(Object.entries(configsOf(world)))
  const text = files.get(configFileOf(number))
  return text === undefined ? undefined : CONFIG.parse(JSON.parse(text))
}

// 同じボードに 2 回登録すると、前の登録に追加する
function register(world: World, number: string, settings: Settings): void {
  const before = settingsOf(world, number)
  const aggregation = settings.aggregation_repo ?? before?.aggregation_repo
  addConfig(world, number, configWith(number, {
    repositories: [...before?.repositories ?? [], ...settings.repositories ?? []],
    ...aggregation !== undefined && { aggregation_repo: aggregation },
  }))
}

Given(/^リポジトリに、(?:`acme` の)?ボード `#(\d)` の設定ファイル(?: `github\.com_acme_\d` )?がある$/u, function (this: World, number: string) {
  addConfig(this, number, configWith(number))
})

Given(/^ボード `#(\d)` に、(?:開発ブランチが `main` の )?`(acme\/\w+)` が登録されている$/u, function (this: World, number: string, slug: string) {
  register(this, number, registering(slug))
})

Given('設定ファイルに、開発ブランチが `main` の `acme\\/demo` が登録されている', function (this: World) {
  register(this, '1', registering('acme/demo'))
})

Given('ボード `#1` と `#2` の両方に、`acme\\/demo` が登録されている', function (this: World) {
  for (const number of ['1', '2']) register(this, number, registering('acme/demo'))
})

Given('リポジトリに、`acme\\/web` だけを登録したボード `#1` の設定ファイルがある', function (this: World) {
  addConfig(this, '1', configWith('1', registering('acme/web')))
})

Given(/^ボード `#(\d)` に、Epic を作成するリポジトリとして `([\w/]+)` が登録されている$/u, function (this: World, number: string, slug: string) {
  register(this, number, { aggregation_repo: slug })
})

Given(/^ボード `#(\d)` に、Epic を作成するリポジトリが登録されていない$/u, function (this: World, number: string) {
  const settings = settingsOf(this, number)
  assert.ok(settings !== undefined, `ボード #${number} の設定ファイルが無い`)
  assert.equal(settings.aggregation_repo, undefined)
})

Given('リポジトリに、`acme\\/roadmap` を登録していないボード `#2` の設定ファイルがある', function (this: World) {
  addConfig(this, '2', configWith('2', registering('acme/web')))
})

Given('ボード `#2` の設定ファイルの JSON が、途中で終わっている', function (this: World) {
  addConfig(this, '2', configWith('2').slice(0, 40))
})

Given('アクティブなプロジェクトが無い', function (this: World) {
  const active = path.join(stateOf(this).project, PROJECTS, '.active')
  assert.equal(existsSync(active), false)
})

// remote の無いクローンで project_list を呼ぶ Scenario
const WITHOUT_REMOTE = new WeakSet<World>()

Given('GitHub の remote が無い Git リポジトリに、ボード `#1` の設定ファイルがある', function (this: World) {
  addConfig(this, '1', configWith('1', registering('acme/demo')))
  WITHOUT_REMOTE.add(this)
})

// 呼び出し

async function listProjects(world: World, input: Readonly<Record<string, unknown>> = {}): Promise<void> {
  useFakeGit(world)
  if (WITHOUT_REMOTE.has(world)) stateOf(world).fakeGits.at(-1)?.respond(process.cwd(), { remote: { stdout: '', isOptional: true } })
  await callTools(world, [{ name: 'project_list', arguments: input }])
}

When(/^エージェントが、(?:`acme\/demo` のクローンで、|リポジトリを指定せずに、)?プロジェクトの一覧を取得する$/u, async function (this: World) {
  await listProjects(this)
})

When(/^エージェントが、(?:`acme\/demo` のクローンで )?`(acme\/\w+)` を指定して、プロジェクトの一覧を取得する$/u, async function (this: World, repository: string) {
  await listProjects(this, { repo: repository })
})

// read のボードを読み取り、同じボードを指定する。changes は、read と異なる入力
async function activate(world: World, read: Board, changes: Readonly<Record<string, unknown>> = {}): Promise<void> {
  BEFORE.set(world, configsOf(world))
  const reads = { project: projectRead(read), fields: fieldsRead(read) }
  await callTools(world, [{ name: 'project_activate', arguments: { project: String(read.number), host: read.host, owner: read.owner, reads, ...changes } }])
}

When('エージェントが、ボードのプロジェクトをアクティブにする', async function (this: World) {
  await activate(this, currentBoard(this))
})

When(/^エージェントが、ボード `#(\d)` のプロジェクトをアクティブにする$/u, async function (this: World, number: string) {
  await activate(this, boardOf({ number: Number(number) }))
})

When('エージェントが、設定ファイルの名前 `github.com_acme_2` だけを指定して、プロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf({ number: 2 }), { project: 'github.com_acme_2', host: undefined, owner: undefined })
})

When('エージェントが、設定ファイルの名前 `github.com_acme_9` を指定して、プロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf({ number: 9 }), { project: 'github.com_acme_9', host: undefined, owner: undefined })
})

When('エージェントが、ボード `#1` の読み取りの結果で、ボード `#3` のプロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf(), { project: '3' })
})

When('エージェントが、`other` のボードの読み取りの結果で、`acme` のボードのプロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf({ owner: 'other' }), { owner: 'acme' })
})

When('エージェントが、`github.com` のボードの読み取りの結果で、`ghes.example.com` のボードのプロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf(), { host: 'ghes.example.com' })
})

When('エージェントが、所有者に `Acme` を指定して、ボードのプロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf(), { owner: 'Acme' })
})

When('エージェントが、ボードとフィールドの両方を読み取らずに、プロジェクトをアクティブにする', async function (this: World) {
  await activate(this, boardOf(), { reads: {} })
})

When('エージェントが、フィールドの一覧の 1 ページ目だけを読み取り、プロジェクトをアクティブにする', async function (this: World) {
  await activate(this, currentBoard(this))
})

// 結果

function lastResult(world: World): Readonly<Record<string, unknown>> {
  const result = stateOf(world).results.at(-1)
  assert.ok(result !== undefined, 'ツールの結果が無い')
  return { ...result.structuredContent, isError: result.isError === true, text: result.content.map(item => item.text ?? '').join('\n') }
}

function succeeded(world: World): Readonly<Record<string, unknown>> {
  const result = lastResult(world)
  assert.equal(result['isError'], false, String(result['text']))
  return result
}

function failedWith(world: World, kind: string): string {
  const result = lastResult(world)
  assert.deepEqual({ isError: result['isError'], kind: result['kind'] }, { isError: true, kind })
  return String(result['text'])
}

Then('ボードの設定ファイルが作成される', function (this: World) {
  succeeded(this)
  assert.deepEqual(Object.keys(configsOf(this)), [BOARD_CONFIG])
})

Then('設定ファイルに、7 つの列の ID が記録される', function (this: World) {
  assert.deepEqual(savedConfig(this).project.fields.workflow.options, optionsOf(COLUMNS, currentBoard(this).columns))
})

Then('設定ファイルに、6 つの列の ID が記録される', function (this: World) {
  const { options } = savedConfig(this).project.fields.workflow
  assert.deepEqual(Object.fromEntries(REQUIRED.map(name => [keyOf(name), options[keyOf(name)]])), optionsOf(REQUIRED, currentBoard(this).columns))
})

Then('設定ファイルに、`Blocked` の列が記録されない', function (this: World) {
  assert.equal(Object.hasOwn(savedConfig(this).project.fields.workflow.options, 'blocked'), false)
})

Then('設定ファイルの `Ready` の列の ID が、作成し直した列の ID になる', function (this: World) {
  assert.equal(savedConfig(this).project.fields.workflow.options['ready'], 'recreated-ready')
})

Then('設定ファイルに、`Needs Attention` の ID が記録される', function (this: World) {
  assert.equal(savedConfig(this).project.fields.status?.options['needs_attention'], currentBoard(this).labels.get('Needs Attention'))
})

const LISTED = z.array(z.looseObject({ active: z.boolean(), owner: z.string(), project_number: z.number() }))

async function listedProjects(world: World): Promise<z.infer<typeof LISTED>> {
  succeeded(world)
  await callTools(world, [{ name: 'project_list', arguments: {} }])
  return LISTED.parse(succeeded(world)['projects'])
}

Then('プロジェクトの一覧で、ボード `#2` のプロジェクトだけがアクティブになる', async function (this: World) {
  const projects = await listedProjects(this)
  assert.deepEqual(projects.map(({ project_number: number, active }) => [number, active]), [[1, false], [2, true]])
})

Then('プロジェクトの一覧に、`acme` のボードのプロジェクトだけが表示される', async function (this: World) {
  const projects = await listedProjects(this)
  assert.deepEqual(projects.map(({ owner, project_number: number }) => [owner, number]), [['acme', 1]])
})

Then('ボード `#3` を読み取るように案内される', function (this: World) {
  assert.match(failedWith(this, 'invalid-input'), /projects_get \(method get_project, owner acme, project_number 3\)/u)
})

Then('`acme` のボードを読み取るように案内される', function (this: World) {
  assert.match(failedWith(this, 'invalid-input'), /projects_get \(method get_project, owner acme, project_number 1\)/u)
})

Then('`ghes.example.com` のボードを読み取るように案内される', function (this: World) {
  assert.match(failedWith(this, 'invalid-input'), /read the board on ghes\.example\.com with projects_get/u)
})

Then('設定ファイルが見つからないことを理由に、失敗する', function (this: World) {
  assert.match(failedWith(this, 'project-not-found'), /project config not found: github\.com_acme_9/u)
})

Then('指定できる設定ファイルの名前として、`github.com_acme_1` が返される', function (this: World) {
  assert.match(failedWith(this, 'project-not-found'), /^\s*available: github\.com_acme_1$/mu)
})

Then('不足する列として、`Ready` が返される', function (this: World) {
  assert.match(failedWith(this, 'not-initialized'), /missing options: Ready$/mu)
})

Then('不足するフィールドとして、`pecot-status` が返される', function (this: World) {
  assert.match(failedWith(this, 'not-initialized'), /has no pecot-status field$/mu)
})

Then('`project_check` で、ボードに不足する列を確認するように案内される', function (this: World) {
  assert.match(failedWith(this, 'not-initialized'), /project_check with owner: "acme", project: 1 /u)
})

Then('ボードを、公式の MCP のツール `projects_get` で読み取るように案内される', function (this: World) {
  assert.match(failedWith(this, 'invalid-input'), /with projects_get \(method get_project, owner acme, project_number 1\)/u)
})

Then('フィールドを、公式の MCP のツール `projects_list` で読み取るように案内される', function (this: World) {
  assert.match(failedWith(this, 'invalid-input'), /with projects_list \(method list_project_fields, owner acme, project_number 1\)/u)
})

Then('フィールドの続きのページを読み取るように案内される', function (this: World) {
  assert.match(failedWith(this, 'invalid-input'), /has a next page; read it with perPage 50, or with after/u)
})

Then('設定ファイルの `acme\\/demo` の開発ブランチが、`develop` のまま変化しない', function (this: World) {
  assert.deepEqual(savedConfig(this).repositories, [{ ...DEMO, develop_branch: 'develop' }])
})

Then('Epic を作成するリポジトリが、`acme\\/roadmap` のまま変化しない', function (this: World) {
  assert.equal(savedConfig(this).aggregation_repo, 'acme/roadmap')
})

Then('設定ファイルの JSON の誤りを理由に、失敗する', function (this: World) {
  assert.match(failedWith(this, 'config-invalid'), /invalid config file: \S*github\.com_acme_1\.json: .*JSON/u)
})

Then('`team-board.json` の JSON の誤りを理由に、失敗する', function (this: World) {
  assert.match(failedWith(this, 'config-invalid'), /invalid config file: \S*team-board\.json: .*JSON/u)
})

Then(/^(?:2 つの)?設定ファイルが変化しない$/u, function (this: World) {
  const before = BEFORE.get(this)
  assert.notDeepEqual(before, {})
  assert.deepEqual(configsOf(this), before)
})

Then('新しい設定ファイルが作成されない', function (this: World) {
  assert.deepEqual(Object.keys(configsOf(this)), [TEAM_BOARD])
})

Then('ボード `#1` の設定ファイルが、`github.com_acme_1.json` だけになる', function (this: World) {
  succeeded(this)
  assert.deepEqual(Object.keys(configsOf(this)), [BOARD_CONFIG])
})

Then('`github.com_acme_1.json` に、`acme\\/demo` が登録されている', function (this: World) {
  assert.deepEqual(savedConfig(this).repositories, [DEMO])
})

Then('変更の前と後の名前が返される', function (this: World) {
  assert.deepEqual(succeeded(this)['config_moved'], { from: TEAM_BOARD, to: BOARD_CONFIG })
})

Then('1 つを残して削除する設定ファイルとして、`team-board.json` と `github.com_acme_1.json` が返される', function (this: World) {
  const text = failedWith(this, 'config-invalid')
  assert.deepEqual(Array.from(text.matchAll(/^\s*- (\S+)$/gmu), match => match[1]), [BOARD_CONFIG, TEAM_BOARD])
  assert.match(text, /remove all but one/u)
})

const CHANGES: Readonly<Record<string, string>> = { 設定ファイルを作成したこと: 'create', 設定ファイルを更新したこと: 'update', 設定ファイルを変更しなかったこと: 'unchanged' }

for (const [sentence, change] of Object.entries(CHANGES)) {
  Then(`${sentence}が返される`, function (this: World) {
    assert.equal(succeeded(this)['change'], change)
  })
}

// project_list の結果

const BOARD_ROW = z.looseObject({ name: z.string(), active: z.boolean(), owner: z.string().optional(), project_number: z.number().optional() })
const WARNINGS = z.array(z.string()).default([])

function rowsOf(world: World): readonly z.infer<typeof BOARD_ROW>[] {
  return z.array(BOARD_ROW).parse(succeeded(world)['projects'])
}

const PROBLEMS = z.array(z.looseObject({ field: z.string(), message: z.string() })).default([])
const READINESS = z.looseObject({ text: z.string() })
const JUDGED = z.array(z.looseObject({ readiness: READINESS })).default([])

/**
使用するボードを決定できない理由。project_get はエラーで、project_list は警告で、issue_check は problems で、issue_judge は判定の文で返す
*/
export function undecidedReason(world: World): string {
  const result = stateOf(world).results.at(-1)
  if (result?.isError === true) return String(result.structuredContent['detail'])
  const { warnings, problems, issues } = succeeded(world)
  const reasons = [
    ...WARNINGS.parse(warnings).filter(text => text.startsWith('board is not decided: ')),
    ...PROBLEMS.parse(problems).filter(({ field }) => field === 'repo').map(({ message }) => message),
    ...JUDGED.parse(issues).map(({ readiness }) => readiness.text),
  ]
  assert.equal(reasons.length, 1, `使用するボードを決定できない理由が 1 件でない: ${JSON.stringify(reasons)}`)
  return reasons.join('')
}

function configPathOf(world: World, number: string): string {
  return path.join(stateOf(world).project, PROJECTS, configFileOf(number))
}

Then(/^`(github\.com_acme_\d)` のボードとして、`acme` の `#(\d)` が返される$/u, function (this: World, name: string, number: string) {
  const row = rowsOf(this).find(project => project.name === name)
  assert.deepEqual([row?.owner, row?.project_number], ['acme', Number(number)])
})

Then('ボード `#2` のプロジェクトだけが、アクティブとして返される', function (this: World) {
  assert.deepEqual(rowsOf(this).map(({ project_number: number, active }) => [number, active]), [[1, false], [2, true]])
})

Then('ボード `#1` が一覧に含まれる', function (this: World) {
  assert.ok(rowsOf(this).some(({ owner, project_number: number }) => owner === 'acme' && number === 1))
})

Then(/^`(acme\/\w+)` の Issue に使用するボードとして、`#(\d)` が返される$/u, function (this: World, repository: string, number: string) {
  assert.deepEqual(succeeded(this)['board'], { repository, name: `github.com_acme_${number}`, owner: 'acme', project_number: Number(number) })
})

Then(/^(?:`acme\/demo` の Issue に)?使用するボードが返されない$/u, function (this: World) {
  assert.equal(Object.hasOwn(succeeded(this), 'board'), false)
})

Then('`acme\\/demo` が 2 つのボードに登録されていることが、理由として返される', function (this: World) {
  assert.match(undecidedReason(this), /acme\/demo is in 2 project configs/u)
})

Then('`github.com_acme_1` か `github.com_acme_2` をアクティブにするように案内される', function (this: World) {
  assert.match(undecidedReason(this), /none of them is active(?:\n\s*|; )call project_activate with project: <NAME>(?:\n\s*|; )available: github\.com_acme_1, github\.com_acme_2\)?$/u)
})

Then('`acme\\/demo` がどのボードにも登録されていないことが、理由として返される', function (this: World) {
  assert.match(undecidedReason(this), /acme\/demo is not in any project config/u)
})

Then('使用する設定として、`github.com_acme_1` か `github.com_acme_2` を指定するように案内される', function (this: World) {
  assert.match(undecidedReason(this), /choose one with project: <NAME>\n\s*available: github\.com_acme_1, github\.com_acme_2$/u)
})

Then(/^ボード `#1` の設定ファイルに、`acme\/(\w+)` を登録するように案内される$/u, function (this: World, name: string) {
  const text = undecidedReason(this)
  assert.ok(text.includes(`add an entry with "owner": "acme", "name": "${name}" and "develop_branch" to repositories`) && text.includes(configPathOf(this, '1')), text)
})

Then('設定ファイルの無いことが、理由として返される', function (this: World) {
  assert.match(undecidedReason(this), /no project config exists/u)
})

Then('`project_activate` で、ボードの設定ファイルを作成するように案内される', function (this: World) {
  assert.match(undecidedReason(this), /create one: call project_activate with project: <NUMBER>, host: <HOST>, owner: <OWNER>$/u)
})

Then('対象のリポジトリを決定できないことが、理由として返される', function (this: World) {
  assert.match(undecidedReason(this), /repository is ambiguous/u)
})

Then('リポジトリを指定するように案内される', function (this: World) {
  assert.match(undecidedReason(this), /pass repo: <owner\/repo>$/u)
})

Then('ボード `#2` に登録されたリポジトリを読み取れないことが、理由として返される', function (this: World) {
  assert.match(undecidedReason(this), /the repositories of github\.com_acme_2 cannot be read/u)
})

Then('ボード `#2` の設定ファイルを修正するように案内される', function (this: World) {
  const text = undecidedReason(this)
  assert.ok(text.includes('fix the config file') && text.includes(configPathOf(this, '2')), text)
})

Then('ボード `#2` の設定ファイルのパスと、JSON の誤りが返される', function (this: World) {
  const isFailed = stateOf(this).results.at(-1)?.isError === true
  const texts = isFailed ? [failedWith(this, 'config-invalid')] : WARNINGS.parse(succeeded(this)['warnings'])
  assert.ok(texts.some(text => text.includes(`invalid config file: ${configPathOf(this, '2')}: `) && text.includes('JSON')), texts.join('\n'))
})
