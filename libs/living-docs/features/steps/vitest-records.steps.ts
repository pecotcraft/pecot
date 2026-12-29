import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { literal, REPO_ROOT, runDocumentString, temporaryDirectory, writeText } from './world.js'
import type { LivingDocumentsWorld } from './world.js'

const SOURCE = path.join(REPO_ROOT, 'libs/living-docs/src/vitest')
const VITEST = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const FIXTURES = path.join(REPO_ROOT, 'libs/living-docs/tests/fixtures/scenario-vitest')
const TEST_FILE = 'tests/sample.test.ts'
const TEST_NAME = '合計を返す'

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
  writeText(world.directory, 'project.json', '{ "name": "sample" }\n')
  const created: Project = { hasReporter: true, hasSetup: false, body: [], target: '' }
  projects.set(world, created)
  return created
}

const STEPS = [
  'await givenStep(\'条件\', () => {})',
  'const value = await whenStep(\'操作\', () => 3)',
  'await thenStep(\'結果\', () => { expect(value).toBe(3) })',
]
const FAILING_STEPS = [...STEPS.slice(0, 2), 'await thenStep(\'結果\', () => { expect(1).toBe(2) })']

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

function run(world: LivingDocumentsWorld, documentString: string): void {
  writeProject(world)
  world.command = runDocumentString(`CI=true NO_COLOR=1 ${documentString}`, { VITEST }, world.directory)
  project(world).target = /NX_TASK_TARGET_TARGET=(\S+)/u.exec(documentString)?.[1] ?? ''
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

Given(literal('vitest の設定の `reporters` に、`allureReporter` を追加した project がある'), function (this: LivingDocumentsWorld) {
  project(this)
})

Given(literal('vitest の設定の `setupFiles` に、`unique-titles.ts` を追加している'), function (this: LivingDocumentsWorld) {
  Object.assign(project(this), { hasReporter: false, hasSetup: true })
})

Given(literal('テストのファイルの `describe(\'読む\')` の中に、題が `a を読む` のテストが 2 つある'), function (this: LivingDocumentsWorld) {
  project(this).file = readFileSync(path.join(FIXTURES, 'duplicated.ts'), 'utf8')
})

Given(literal('テストのファイルの 2 つの `describe` の中に、題が `a を読む` のテストが 1 つずつある'), function (this: LivingDocumentsWorld) {
  project(this).file = readFileSync(path.join(FIXTURES, 'separate.ts'), 'utf8')
})

Given(literal('project の `interface/generated.json` に、ID が `PW-ISSUE-CREATE` で名前が `issue_create` の項目がある'), function (this: LivingDocumentsWorld) {
  project(this)
  const definitions = { prefix: 'PW', plugin: 'sample', entries: [{ id: 'PW-ISSUE-CREATE', name: 'issue_create' }] }
  writeText(this.directory, 'interface/generated.json', `${JSON.stringify(definitions)}\n`)
})

Given(literal('テストが、`verifies` で ID `PW-ISSUE-CREATE-01` を記録している'), function (this: LivingDocumentsWorld) {
  project(this).body.push('await verifies(context, \'PW-ISSUE-CREATE-01\')', ...STEPS)
})

Given(literal('テストが、`verifies` に ID `PW-ISSUE-CREATE-01` を指定している'), function (this: LivingDocumentsWorld) {
  project(this).body.push('await verifies(context, \'PW-ISSUE-CREATE-01\')', ...STEPS)
})

Given(literal('テスト `tests/sample.test.ts` が、`verifies` を呼び出していない'), function (this: LivingDocumentsWorld) {
  assert.ok(!testFile(project(this).body).includes('await verifies('))
})

Given(literal('project の `test-levels.txt` に、`component tests/sample.test.ts` の行がある'), function (this: LivingDocumentsWorld) {
  project(this)
  writeText(this.directory, 'test-levels.txt', `component ${TEST_FILE}\n`)
})

Given(literal('テストが、`explains` に「合計を確認する」を渡している'), function (this: LivingDocumentsWorld) {
  project(this).body.push('await explains(\'合計を確認する\')')
})

Given(literal('同じテストが、`verifies` に ID `PW-ISSUE-CREATE-01` を渡している'), function (this: LivingDocumentsWorld) {
  project(this).body.push('await verifies(context, \'PW-ISSUE-CREATE-01\')')
})

Given(literal('同じテストが、`givenStep`・`whenStep`・`thenStep` を、名前「条件」「操作」「結果」で 1 回ずつ呼び出している'), function (this: LivingDocumentsWorld) {
  project(this).body.push(...STEPS)
})

Given(literal('同じテストが、`attachText` に名前「出力」と文字列 `hello` を渡している'), function (this: LivingDocumentsWorld) {
  project(this).body.push('attachText(\'出力\', \'hello\', \'.txt\')')
})

Given(literal('テストが、`givenStep`・`whenStep`・`thenStep` を、この順に 1 回ずつ呼び出している'), function (this: LivingDocumentsWorld) {
  project(this).body.push(...FAILING_STEPS)
})

Given(literal('`thenStep` の本体が、`expect(1).toBe(2)` を実行している'), function (this: LivingDocumentsWorld) {
  assert.ok(project(this).body.some(line => line.includes('thenStep') && line.includes('expect(1).toBe(2)')))
})

Given(literal('テストが、`explains`・`verifies`・`givenStep`・`whenStep`・`thenStep`・`attachText` を呼び出している'), function (this: LivingDocumentsWorld) {
  project(this).body.push('await explains(\'合計を確認する\')', 'await verifies(context, \'PW-ISSUE-CREATE-01\')', ...STEPS, 'attachText(\'出力\', \'hello\', \'.txt\')')
})

Given(literal('`whenStep` の本体が 3 を返し、`thenStep` の本体が、その値が 3 であることを確認している'), function (this: LivingDocumentsWorld) {
  const { body } = project(this)
  assert.ok(body.includes(STEPS[1] ?? '') && body.includes(STEPS[2] ?? ''))
})

When(/^開発者が、nx で project `sample` の target `[\w-]+` を実行する$/u, function (this: LivingDocumentsWorld, documentString: string) {
  run(this, documentString)
})

When(literal('開発者が、nx を使用せずに `vitest run` を実行する'), function (this: LivingDocumentsWorld, documentString: string) {
  run(this, documentString)
})

When(literal('開発者が、そのファイルを vitest で実行する'), function (this: LivingDocumentsWorld, documentString: string) {
  run(this, documentString)
})

Then(literal('project の `test-results/test-lib/allure-results` に、テストごとの結果のファイルがある'), function (this: LivingDocumentsWorld) {
  assert.equal(result(this).status, 'passed')
})

Then(literal('同じディレクトリの `environment.properties` に、OS の名前と Node.js のバージョンがある'), function (this: LivingDocumentsWorld) {
  const text = readFileSync(path.join(resultsDirectory(this), 'environment.properties'), 'utf8')
  assert.match(text, /^OS=.+\nNode\.js=v\d+/u)
  assert.ok(text.includes(`Node.js=${process.version}`), text)
})

Then(literal('project に `test-results` のディレクトリを作成しない'), function (this: LivingDocumentsWorld) {
  assert.equal(this.command?.status, 0, output(this))
  assert.ok(!existsSync(path.join(this.directory, 'test-results')))
})

Then(literal('そのテストの結果のラベルの `project` が `sample`、`lane` が `test-mcp` になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual([label(this, 'project'), label(this, 'lane')], [['sample'], ['test-mcp']])
})

Then(literal('同じ結果のラベルの `feature` が `issue_create`、`story` が `PW-ISSUE-CREATE-01` になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual([label(this, 'feature'), label(this, 'story')], [['issue_create'], ['PW-ISSUE-CREATE-01']])
})

Then(literal('そのテストの結果のラベルの `feature` が、リポジトリのルートからのテストのディレクトリになる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'feature'), [path.posix.dirname(TEST_FILE)])
})

Then(literal('`story` が、リポジトリのルートからのテストのファイルのパスになる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'story'), [TEST_FILE])
})

Then(literal('`tests/sample.test.ts` のテストの結果のラベルの `layer` が、`component` になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'layer'), ['component'])
})

Then(literal('「同じ題のテストが重なる」と `読む > a を読む` を表示する'), function (this: LivingDocumentsWorld) {
  const text = output(this)
  assert.ok(text.includes('同じ題のテストが重なる') && text.includes('読む > a を読む'), text)
})

Then(literal('そのテストの結果の説明が、「合計を確認する」になる'), function (this: LivingDocumentsWorld) {
  assert.equal(result(this).description, '合計を確認する')
})

Then(/^(?:そのテストの)?結果に、値が `PW-ISSUE-CREATE-01` の tag がある$/u, function (this: LivingDocumentsWorld) {
  assert.deepEqual(label(this, 'tag'), ['PW-ISSUE-CREATE-01'])
})

Then(literal('そのテストの結果に、ドキュメントサイトへのリンクが無い'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(result(this).links, [])
})

Then(literal('結果のステップに、「条件」「操作」「結果」を含む 3 つが、この順にある'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(result(this).steps.map(({ name }) => name).filter(name => /^(?:Given|When|Then): /u.test(name)), ['Given: 条件', 'When: 操作', 'Then: 結果'])
})

Then(literal('結果に、名前が「出力」で中身が `hello` の添付がある'), function (this: LivingDocumentsWorld) {
  const found = result(this)
  const attached = [...found.attachments, ...found.steps.flatMap(step => step.attachments ?? [])].filter(({ name }) => name === '出力')
  assert.deepEqual(attached.map(({ source }) => readFileSync(path.join(resultsDirectory(this), source), 'utf8')), ['hello'])
})

Then(literal('そのテストが失敗する'), function (this: LivingDocumentsWorld) {
  assert.deepEqual([this.command?.status, result(this).status], [1, 'failed'])
})

Then(literal('そのテストの結果の Then のステップの状態が、失敗になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(result(this).steps.filter(({ name }) => name.startsWith('Then: ')).map(({ status }) => status), ['failed'])
})

Then(literal('Given と When のステップの状態が、成功になる'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(result(this).steps.filter(({ name }) => /^(?:Given|When): /u.test(name)).map(({ status }) => status), ['passed', 'passed'])
})

Then(literal('テストが成功する'), function (this: LivingDocumentsWorld) {
  assert.equal(this.command?.status, 0, output(this))
})

Then(literal('警告を表示せず、project に `test-results` のディレクトリを作成しない'), function (this: LivingDocumentsWorld) {
  assert.ok(!/warn/iu.test(output(this)), output(this))
  assert.ok(!existsSync(path.join(this.directory, 'test-results')))
})

Then(/^終了コードが (\d+) になる$/u, function (this: LivingDocumentsWorld, expected: string) {
  assert.equal(this.command?.status, Number(expected), output(this))
})
