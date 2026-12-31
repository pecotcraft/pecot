import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { literal, REPO_ROOT, runNode, temporaryDirectory, writeText } from './world.js'
import type { LivingDocumentsWorld } from './world.js'

const SOURCE = path.join(REPO_ROOT, 'libs/living-docs/src/vitest')
const VITEST = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const FIXTURES = path.join(REPO_ROOT, 'libs/living-docs/tests/fixtures/scenario-vitest')
const TEST_FILE = 'tests/sample.test.ts'
const TEST_NAME = '合計を返す'
const PROJECT_NAME = 'sample'
const DEFAULT_TARGET = 'test-lib'
// テストが確認する、ツール issue_create の振る舞いの項目の ID
const ITEM_ID = 'PW-ISSUE-CREATE'
const BEHAVIOR_ID = `${ITEM_ID}-01`

const text = z.string()
const attachmentSchema = z.object({ name: text, source: text })
// 添付は、allure が名前だけのステップとして記録することがある
const attachmentsSchema = z.array(attachmentSchema)
const stepSchema = z.object({ name: text, status: text.optional(), attachments: attachmentsSchema.optional() })
const labelSchema = z.object({ name: text, value: text })
const linkSchema = z.object({ name: text.optional(), type: text.optional() })
const resultSchema = z.object({
  name: z.string(),
  status: z.string(),
  description: z.string().optional(),
  labels: z.array(labelSchema),
  links: z.array(linkSchema),
  steps: z.array(stepSchema),
  attachments: attachmentsSchema,
})
type Result = z.infer<typeof resultSchema>

// シナリオごとの一時の project。Given がテストの本体の行と設定を追加し、When がファイルを作成して vitest を実行する
interface Project {
  hasReporter: boolean
  hasSetup: boolean
  // テストの本体の行。空なら、ステップを 1 回ずつ呼び出す既定の本体にする
  body: string[]
  // テストのファイルの全体。指定があれば、body を使用しない
  file?: string
  // vitest を実行した nx の target。nx を使用しないシナリオでは空にする
  target: string
}

const projects = new WeakMap<LivingDocumentsWorld, Project>()

function project(world: LivingDocumentsWorld): Project {
  const known = projects.get(world)
  if (known !== undefined) return known
  world.directory = temporaryDirectory()
  // 一時の project から、このリポの vitest と allure を解決する
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(world.directory, 'node_modules'))
  writeText(world.directory, 'nx.json', '{}\n')
  writeText(world.directory, 'project.json', `${JSON.stringify({ name: PROJECT_NAME })}\n`)
  const created: Project = { hasReporter: true, hasSetup: false, body: [], target: '' }
  projects.set(world, created)
  return created
}

const STEPS = [
  'await givenStep(\'条件\', () => {})',
  'const value = await whenStep(\'操作\', () => 3)',
  'await thenStep(\'結果\', () => { expect(value).toBe(3) })',
]
const FAILING_THEN_STEP = 'await thenStep(\'結果\', () => { expect(1).toBe(2) })'
const EXPLAINS = 'await explains(\'合計を確認する\')'
const VERIFIES = `await verifies(context, '${BEHAVIOR_ID}')`
const ATTACH_TEXT = 'attachText(\'出力\', \'hello\', \'.txt\')'

function testFile(body: readonly string[]): string {
  const lines = body.length === 0 ? STEPS : body
  const template = readFileSync(path.join(FIXTURES, 'sample.template.ts'), 'utf8')
  return template.split('__SOURCE__').join(SOURCE).split('// BODY').join(lines.join('\n    '))
}

function writeProject(world: LivingDocumentsWorld): void {
  const { hasReporter, hasSetup, body, file } = project(world)
  writeText(world.directory, 'vitest.config.mjs', [
    'import { defineConfig } from \'vitest/config\'',
    `import { allureReporter } from '${SOURCE}/allure-reporter.js'`,
    'export default defineConfig({',
    '  test: {',
    '    include: [\'tests/**/*.test.ts\'],',
    hasReporter ? '    reporters: [\'default\', ...allureReporter(import.meta.dirname)],' : '',
    hasSetup ? `    setupFiles: ['${SOURCE}/unique-titles.ts'],` : '',
    '  },',
    '})',
    '',
  ].join('\n'))
  writeText(world.directory, TEST_FILE, file ?? testFile(body))
}

// target を指定すると、nx がその target を実行するときと同じ環境変数を追加する
function run(world: LivingDocumentsWorld, target?: string): void {
  writeProject(world)
  const nx = target === undefined ? {} : { NX_TASK_TARGET_PROJECT: PROJECT_NAME, NX_TASK_TARGET_TARGET: target }
  world.command = runNode([VITEST, 'run'], { CI: 'true', NO_COLOR: '1', ...nx }, world.directory)
  project(world).target = target ?? ''
}

function resultsDirectory(world: LivingDocumentsWorld): string {
  return path.join(world.directory, 'test-results', project(world).target, 'allure-results')
}

function output(world: LivingDocumentsWorld): string {
  return `${world.command?.stdout ?? ''}${world.command?.stderr ?? ''}`
}

// テストの結果を 1 つ読み取る。結果のファイルが無ければ、vitest の出力を示して失敗する
function result(world: LivingDocumentsWorld): Result {
  const directory = resultsDirectory(world)
  assert.ok(existsSync(directory), `結果のディレクトリが無い。vitest の出力: ${output(world)}`)
  const files = readdirSync(directory).filter(file => file.endsWith('-result.json'))
  const texts = files.map(file => readFileSync(path.join(directory, file), 'utf8'))
  const results = texts.map(content => resultSchema.parse(JSON.parse(content)))
  const found = results.find(({ name }) => name === TEST_NAME)
  assert.ok(found, `「${TEST_NAME}」の結果が無い: ${files.join(' ')}`)
  return found
}

function label(world: LivingDocumentsWorld, name: string): readonly string[] {
  return result(world).labels.filter(item => item.name === name).map(({ value }) => value)
}

function stepStatuses(world: LivingDocumentsWorld, kind: RegExp): readonly (string | undefined)[] {
  return result(world).steps.filter(({ name }) => kind.test(name)).map(({ status }) => status)
}

Given(literal('project のテストに、`allureReporter` が設定されている'), function (this: LivingDocumentsWorld) {
  Object.assign(project(this), { hasReporter: true })
})

Given(literal('project のテストに、`unique-titles` が設定されている'), function (this: LivingDocumentsWorld) {
  Object.assign(project(this), { hasReporter: false, hasSetup: true })
})

Given(literal('`describe`「読む」の中に、題が「a を読む」のテストが 2 つある'), function (this: LivingDocumentsWorld) {
  project(this).file = readFileSync(path.join(FIXTURES, 'duplicated.ts'), 'utf8')
})

Given(literal('`describe`「読む」と `describe`「書く」の中に、題が「a を読む」のテストが 1 つずつある'), function (this: LivingDocumentsWorld) {
  project(this).file = readFileSync(path.join(FIXTURES, 'separate.ts'), 'utf8')
})

Given(literal('project のインタフェース定義書に、ツール issue_create がある'), function (this: LivingDocumentsWorld) {
  project(this)
  const definitions = { prefix: 'PW', plugin: PROJECT_NAME, entries: [{ id: ITEM_ID, name: 'issue_create' }] }
  writeText(this.directory, 'interface/generated.json', `${JSON.stringify(definitions)}\n`)
})

Given(/^(?:同じ)?テストが、(?:確認する|issue_create の振る舞いの)項目の ID を指定している$/u, function (this: LivingDocumentsWorld) {
  project(this).body.push(VERIFIES)
})

Given(literal('テストが、確認する項目の ID を指定していない'), function (this: LivingDocumentsWorld) {
  assert.ok(!testFile(project(this).body).includes('await verifies('))
})

Given(literal('project のテストレベルの設定で、テストのファイルがコンポーネントテストに指定されている'), function (this: LivingDocumentsWorld) {
  project(this)
  writeText(this.directory, 'test-levels.txt', `component ${TEST_FILE}\n`)
})

Given(literal('テストが、説明「合計を確認する」を指定している'), function (this: LivingDocumentsWorld) {
  project(this).body.push(EXPLAINS)
})

Given(literal('同じテストに、Given「条件」・When「操作」・Then「結果」のステップが、この順にある'), function (this: LivingDocumentsWorld) {
  project(this).body.push(...STEPS)
})

Given(literal('同じテストが、名前が「出力」で内容が「hello」の添付を指定している'), function (this: LivingDocumentsWorld) {
  project(this).body.push(ATTACH_TEXT)
})

Given(literal('テストの Given と When のステップが、成功する内容になっている'), function (this: LivingDocumentsWorld) {
  project(this).body.push(...STEPS.slice(0, 2))
})

Given(literal('同じテストの Then のステップの値の比較が、失敗する内容になっている'), function (this: LivingDocumentsWorld) {
  project(this).body.push(FAILING_THEN_STEP)
})

Given(literal('テストが、説明・確認する項目の ID・ステップ・添付を指定している'), function (this: LivingDocumentsWorld) {
  project(this).body.push(EXPLAINS, VERIFIES, ...STEPS, ATTACH_TEXT)
})

Given(literal('同じテストの Then のステップが、When のステップの返した値を確認している'), function (this: LivingDocumentsWorld) {
  const { body } = project(this)
  assert.ok(body.includes(STEPS[1] ?? '') && body.includes(STEPS[2] ?? ''))
})

When(/^開発者が、nx で project sample の target ([\w-]+) を実行する$/u, function (this: LivingDocumentsWorld, target: string) {
  run(this, target)
})

When(literal('開発者が、nx でテストを実行する'), function (this: LivingDocumentsWorld) {
  run(this, DEFAULT_TARGET)
})

When(/^開発者が、(?:nx を使用せずに)?テストを実行する$/u, function (this: LivingDocumentsWorld) {
  run(this)
})

Then(/^実行したテストの結果が、target ([\w-]+) の結果として記録される$/u, function (this: LivingDocumentsWorld, target: string) {
  assert.deepEqual([project(this).target, result(this).status], [target, 'passed'])
})

Then(literal('テストを実行した環境として、OS の名前と Node.js のバージョンが記録される'), function (this: LivingDocumentsWorld) {
  const content = readFileSync(path.join(resultsDirectory(this), 'environment.properties'), 'utf8')
  assert.deepEqual(/^OS=.+\nNode\.js=(.+)$/mu.exec(content)?.[1], process.version, content)
})

Then(literal('テストの結果が記録されない'), function (this: LivingDocumentsWorld) {
  assert.deepEqual([this.command?.status, existsSync(path.join(this.directory, 'test-results'))], [0, false], output(this))
})

Then(/^結果の (project|target) が、([\w-]+) になる$/u, function (this: LivingDocumentsWorld, item: string, expected: string) {
  assert.deepEqual(label(this, item === 'target' ? 'lane' : item), [expected])
})

Then(literal('結果の、テストが確認する項目の名前が、issue_create になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'feature'), ['issue_create'])
})

Then(literal('結果の、テストが確認する項目の ID が、テストで指定した ID になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'story'), [BEHAVIOR_ID])
})

Then(literal('確認する項目の名前の代わりに、リポジトリのルートからのテストのディレクトリが記録される'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'feature'), [path.posix.dirname(TEST_FILE)])
})

Then(literal('確認する項目の ID の代わりに、リポジトリのルートからのテストのファイルのパスが記録される'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'story'), [TEST_FILE])
})

Then(literal('結果のテストレベルが、コンポーネントテストになる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'layer'), ['component'])
})

Then(/^重複した名前として、「(.+)」が表示される$/u, function (this: LivingDocumentsWorld, name: string) {
  const text = output(this)
  assert.ok(text.includes('同じ題のテストが重なる') && text.includes(name), text)
})

Then(literal('結果の説明が、「合計を確認する」になる'), function (this: LivingDocumentsWorld) {
  assert.equal(result(this).description, '合計を確認する')
})

Then(literal('結果に、テストで指定した ID がある'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'tag'), [BEHAVIOR_ID])
})

Then(literal('結果に、ドキュメントサイトへのリンクが無い'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(result(this).links, [])
})

Then(literal('結果に、Given「条件」・When「操作」・Then「結果」のステップが、この順にある'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(result(this).steps.map(({ name }) => name).filter(name => /^(?:Given|When|Then): /u.test(name)), ['Given: 条件', 'When: 操作', 'Then: 結果'])
})

Then(literal('結果に、名前が「出力」で内容が「hello」の添付がある'), function (this: LivingDocumentsWorld) {
  const found = result(this)
  const attached = [...found.attachments, ...found.steps.flatMap(step => step.attachments ?? [])].filter(({ name }) => name === '出力')
  assert.deepEqual(attached.map(({ source }) => readFileSync(path.join(resultsDirectory(this), source), 'utf8')), ['hello'])
})

Then(literal('テストが失敗する'), function (this: LivingDocumentsWorld) {
  assert.deepEqual([this.command?.status, result(this).status], [1, 'failed'])
})

Then(literal('Then のステップが、失敗として記録される'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(stepStatuses(this, /^Then: /u), ['failed'])
})

Then(literal('Given と When のステップが、成功として記録される'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(stepStatuses(this, /^(?:Given|When): /u), ['passed', 'passed'])
})

Then(/^テストの実行が(成功|失敗)する$/u, function (this: LivingDocumentsWorld, outcome: string) {
  assert.equal(this.command?.status, outcome === '成功' ? 0 : 1, output(this))
})

Then(literal('警告が表示されない'), function (this: LivingDocumentsWorld) {
  // allure-js-commons は、reporter の無いところで呼び出すと、warn の語を含まないこの文を表示する
  assert.doesNotMatch(output(this), /warn|no test runtime is found/iu)
})
