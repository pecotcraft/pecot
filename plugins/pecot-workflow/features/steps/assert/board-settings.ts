// ボードに登録された設定の Scenario の設定ファイルと、取得の呼び出し・確認
import assert from 'node:assert/strict'
import path from 'node:path'

import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'

import { callTools, projectDirectory, PROJECTS, stateOf, useFakeGit, writeTree } from './common-tools-world.js'

interface RegisteredRepository {
  readonly owner: string
  readonly name: string
  readonly develop_branch?: string
  readonly release_branch?: string
}

interface Settings {
  readonly repositories?: readonly RegisteredRepository[]
  readonly aggregation_repo?: string
}

const DEMO: RegisteredRepository = { owner: 'acme', name: 'demo', develop_branch: 'main' }
const WEB: RegisteredRepository = { owner: 'acme', name: 'web', develop_branch: 'main' }
const ROADMAP = 'acme/roadmap'
const TEAM_BOARD = `${PROJECTS}/team-board.json`

// World ごとの、ボードの番号と、登録した設定
const SETTINGS = new WeakMap<World, Map<number, Settings>>()

function nameOf(number: number): string {
  return `github.com_acme_${String(number)}`
}

function fileOf(number: number): string {
  return `${PROJECTS}/${nameOf(number)}.json`
}

function configText(number: number, settings: Settings): string {
  const config = { host: 'github.com', owner: 'acme', project: { number, id: `PVT_${String(number)}`, fields: { workflow: { id: 'PVTSSF_workflow', options: {} } } }, repositories: [], ...settings }
  return `${JSON.stringify(config, undefined, 2)}\n`
}

function write(world: World, files: Readonly<Record<string, string>>): void {
  if (stateOf(world).project === '') projectDirectory(world)
  writeTree(stateOf(world).project, files)
}

// 同じボードに 2 回登録すると、リポジトリを追加する
function register(world: World, number: number, settings: Settings): void {
  const boards = SETTINGS.get(world) ?? new Map<number, Settings>()
  SETTINGS.set(world, boards)
  const before = boards.get(number)
  const merged = { ...before, ...settings, repositories: [...before?.repositories ?? [], ...settings.repositories ?? []] }
  boards.set(number, merged)
  write(world, { [fileOf(number)]: configText(number, merged) })
}

function activate(world: World, number: number): void {
  write(world, { [`${PROJECTS}/.active`]: `${nameOf(number)}.json\n` })
}

// ボードの登録

Given(/^(?:ボード `#1` に、`acme\/demo` が登録されている|設定ファイルが、`acme\/demo` だけを登録した `github\.com_acme_1` の 1 つだけになっている|`acme\/demo` を登録した設定ファイルが、`github\.com_acme_1\.json` だけになっている|ボードの設定に、`acme\/demo` だけが登録されている)$/u, function (this: World) {
  register(this, 1, { repositories: [DEMO] })
})

Given('ボード `#2` に、`acme\\/web` だけが登録されている', function (this: World) {
  register(this, 2, { repositories: [WEB] })
})

Given(/^(?:ボード `#1` と `#2` の両方に、`acme\/demo` が登録されている|`acme\/demo` を登録した設定ファイルとして、`github\.com_acme_1` と `github\.com_acme_2` がある)$/u, function (this: World) {
  for (const number of [1, 2]) register(this, number, { repositories: [DEMO] })
})

Given(/^(?:ボード `#1` に|ボードの設定に)、Epic を作成するリポジトリとして `acme\/roadmap` が登録されている$/u, function (this: World) {
  register(this, 1, { aggregation_repo: ROADMAP })
})

Given('ボードの設定に、Epic を作成するリポジトリが登録されていない', function (this: World) {
  assert.equal(SETTINGS.get(this)?.get(1)?.aggregation_repo, undefined)
})

Given(/^ボードの設定に、開発ブランチが `(\w+)`、リリースブランチが `(\w+)` の `acme\/(\w+)` が登録されている$/u, function (this: World, develop: string, release: string, name: string) {
  register(this, 1, { repositories: [{ owner: 'acme', name, develop_branch: develop, release_branch: release }] })
})

Given('ボードの設定に、開発ブランチの無い `acme\\/demo` が登録されている', function (this: World) {
  register(this, 1, { repositories: [{ owner: 'acme', name: 'demo' }] })
})

Given('ボードの設定に登録された `acme\\/demo` の開発ブランチの名前が、空になっている', function (this: World) {
  register(this, 1, { repositories: [{ ...DEMO, develop_branch: '' }] })
})

Given('別のボードの設定ファイル `team-board.json` の JSON が、途中で終わっている', function (this: World) {
  write(this, { [TEAM_BOARD]: configText(2, { repositories: [WEB] }).slice(0, 40) })
})

// アクティブなプロジェクト

Given('ボード `#2` のプロジェクトがアクティブになっている', function (this: World) {
  activate(this, 2)
})

Given('アクティブなプロジェクトが存在しない', function (this: World) {
  assert.ok(SETTINGS.get(this)?.has(1))
})

Given('`acme\\/roadmap` を登録していないボード `#2` のプロジェクトが、アクティブになっている', function (this: World) {
  register(this, 2, { repositories: [WEB] })
  activate(this, 2)
})

Given('`acme\\/demo` を登録していない `github.com_acme_3` が、アクティブになっている', function (this: World) {
  register(this, 3, { repositories: [WEB] })
  activate(this, 3)
})

Given('`github.com_acme_1` が、アクティブになっている', function (this: World) {
  activate(this, 1)
})

Given('`acme\\/demo` を登録したボード `#1` のプロジェクトが、アクティブになっている', function (this: World) {
  register(this, 1, { repositories: [DEMO] })
  activate(this, 1)
})

Given('アクティブなプロジェクトが、`github.com_acme_2` になっている', function (this: World) {
  register(this, 2, { repositories: [WEB] })
  activate(this, 2)
})

// クローン

Given('`acme\\/demo` に、ブランチ `main` がある', function (this: World) {
  useFakeGit(this)
  const { fakeGits, project } = stateOf(this)
  fakeGits.at(-1)?.respond(project, { 'branch --list main': { stdout: '* main\n', isOptional: true } })
})

Given('GitHub の remote が無い Git リポジトリに、アクティブなボード `#1` の設定ファイルがある', function (this: World) {
  register(this, 1, { repositories: [DEMO] })
  activate(this, 1)
  useFakeGit(this)
  const { fakeGits, project } = stateOf(this)
  for (const directory of [project, process.cwd()]) fakeGits.at(-1)?.respond(directory, repositoryReads(project))
})

const GET = { name: 'project_get', arguments: {} }

When(/^エージェントが、`(acme\/\w+)` の(?:新しい)?クローンで、プロジェクトの設定を取得する$/u, async function (this: World, slug: string) {
  if (stateOf(this).fakeGits.length === 0) useFakeGit(this, slug)
  await callTools(this, [GET])
})

When('エージェントが、リポジトリを指定せずに、プロジェクトの設定を取得する', async function (this: World) {
  await callTools(this, [GET])
})

// 返された設定

const BRANCH = z.string().nullable()
const REPOSITORY = z.looseObject({ full_name: z.string(), develop_branch: BRANCH, release_branch: BRANCH })
const RETURNED = z.looseObject({
  project: z.looseObject({ name: z.string(), number: z.number(), aggregation_repo: z.string().nullable() }),
  repositories: z.array(REPOSITORY),
  configPath: z.string(),
})

function returned(world: World): z.infer<typeof RETURNED> {
  const result = stateOf(world).results.at(-1)
  assert.notEqual(result?.isError, true, JSON.stringify(result))
  return RETURNED.parse(result?.structuredContent)
}

function repositoryOf(world: World, fullName: string): z.infer<typeof REPOSITORY> {
  const found = returned(world).repositories.filter(repository => repository.full_name === fullName)
  assert.equal(found.length, 1, `${fullName} が 1 件でない`)
  const [repository] = found
  assert.ok(repository !== undefined)
  return repository
}

Then(/^ボード `#(\d)` の設定が返される$/u, function (this: World, number: string) {
  const { project } = returned(this)
  assert.deepEqual({ name: project.name, number: project.number }, { name: nameOf(Number(number)), number: Number(number) })
})

Then('Epic を作成するリポジトリとして、`acme\\/roadmap` が返される', function (this: World) {
  assert.equal(returned(this).project.aggregation_repo, ROADMAP)
})

Then(/^`(acme\/\w+)` の開発ブランチとして `(\w+)`、リリースブランチとして `(\w+)` が返される$/u, function (this: World, fullName: string, develop: string, release: string) {
  const { develop_branch, release_branch } = repositoryOf(this, fullName)
  assert.deepEqual({ develop_branch, release_branch }, { develop_branch: develop, release_branch: release })
})

Then('Epic を作成するリポジトリが、未登録の項目として返される', function (this: World) {
  // eslint-disable-next-line unicorn/no-null -- 未登録は null で返る
  assert.equal(returned(this).project.aggregation_repo, null)
})

Then('`acme\\/demo` の開発ブランチが、未登録の項目として返される', function (this: World) {
  // eslint-disable-next-line unicorn/no-null -- 未登録は null で返る
  assert.equal(repositoryOf(this, 'acme/demo').develop_branch, null)
})

Then('`github.com_acme_1.json` の絶対パスが返される', function (this: World) {
  assert.equal(returned(this).configPath, path.join(stateOf(this).project, fileOf(1)))
})

// 返されない設定

function configPathOf(world: World, file: string): string {
  return path.join(stateOf(world).project, file)
}

function detailOf(world: World, kind: string): string {
  const { isError, structuredContent } = stateOf(world).results.at(-1) ?? {}
  assert.deepEqual({ isError, kind: structuredContent?.['kind'] }, { isError: true, kind }, JSON.stringify(structuredContent))
  return String(structuredContent?.['detail'])
}

Then('ボードの設定が返されない', function (this: World) {
  const result = stateOf(this).results.at(-1)
  assert.equal(result?.isError, true, JSON.stringify(result))
  assert.deepEqual(Object.keys(result.structuredContent).filter(key => Object.hasOwn(RETURNED.shape, key)), [])
})

Then('`acme\\/demo` が 2 つのボードに登録されていることが、理由として返される', function (this: World) {
  assert.match(detailOf(this, 'no-active-project'), /^acme\/demo is in 2 project configs, and none of them is active$/mu)
})

Then('`github.com_acme_1` か `github.com_acme_2` をアクティブにするように案内される', function (this: World) {
  const detail = detailOf(this, 'no-active-project')
  assert.match(detail, /call project_activate with project: <NAME>/u)
  assert.match(detail, /^\s*available: github\.com_acme_1, github\.com_acme_2$/mu)
})

Then('`acme\\/new` がどのボードにも登録されていないことが、理由として返される', function (this: World) {
  assert.match(detailOf(this, 'repo-not-in-project'), /^acme\/new is not in any project config/u)
})

Then('`github.com_acme_1` の設定ファイルに、`acme\\/new` を登録するように案内される', function (this: World) {
  const detail = detailOf(this, 'repo-not-in-project')
  const file = configPathOf(this, fileOf(1))
  assert.ok(detail.includes(file), detail)
  assert.match(detail, /repositories/u)
  assert.match(detail, /"owner": ?"acme", ?"name": ?"new"/u)
})

Then('対象のリポジトリを決定できないことが、理由として返される', function (this: World) {
  assert.match(detailOf(this, 'git-unresolved'), /^cannot determine the target repository: /u)
})

Then('リポジトリを指定するように案内される', function (this: World) {
  assert.match(detailOf(this, 'git-unresolved'), /pass repo: <owner\/repo>/u)
})

Then('`team-board.json` のパスと、JSON の誤りが返される', function (this: World) {
  const detail = detailOf(this, 'config-invalid')
  const file = configPathOf(this, TEAM_BOARD)
  assert.ok(detail.includes(`invalid config file: ${file}: `), detail)
  assert.match(detail, /JSON/u)
})
