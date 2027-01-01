import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'
import { Linter } from 'eslint'

import { describeTitleConfig } from '../../src/eslint/describe-title.js'
import { scenarioStepsConfig } from '../../src/eslint/scenario-steps.js'
import { tableKeyConfig } from '../../src/eslint/table-key.js'
import { testDescriptionConfig } from '../../src/eslint/test-description.js'
import { literal, REPO_ROOT } from './world.js'
import type { LivingDocumentsWorld } from './world.js'

const PROJECT_ROOT = path.join(REPO_ROOT, 'libs/repo/living-docs')
const DEFINITIONS = path.join(PROJECT_ROOT, 'tests/fixtures/describe-title/generated.json')
// describeTitleConfig が対象にするファイルの場所
const TEST_FILE = 'tests/interface/sample.test.ts'
const FILES = [TEST_FILE]

// 利用者が eslint.config.js に追加する関数の戻り値を、そのまま flat config にする
const CONFIGS: Readonly<Record<string, () => Linter.Config>> = {
  'test-scenario/steps': () => scenarioStepsConfig(FILES),
  'test-title/table-key': () => tableKeyConfig(FILES),
  'test-description/required': () => testDescriptionConfig(FILES),
}

const GIVEN_STEP = 'givenStepSync(\'g\', () => {})'
const WHEN_STEP = 'whenStepSync(\'w\', () => {})'
const THEN_STEP = 'thenStepSync(\'t\', () => {})'
const CALL_RUN_CASE = 'it.for(rows)(\'$name を読む\', (row) => runCase(row))'

// 検査するテストのコード。キーは、テストのファイルの状態を記載した step の文
const CODES: ReadonlyMap<string, string> = new Map([
  ['いちばん外側の `describe` の題が、変数で指定されている', 'describe(title, () => {})'],
  ['テストの本体の先頭に、説明の文「合計を確認する」がある', 'it(\'t\', async () => { await explains(\'合計を確認する\'); run() })'],
  ['テストに、説明の文が無い', 'it(\'t\', () => { run() })'],
  ['テストの本体で、説明の文が、ほかの処理の後にある', 'it(\'t\', async () => { run(); await explains(\'合計を確認する\') })'],
  ['テストの本体の先頭で、説明の文が変数で指定されている', 'it(\'t\', async () => { await explains(text) })'],
  ['テストに、Given・When・Then のステップが、この順にある', `it('t', () => { ${GIVEN_STEP}; ${WHEN_STEP}; ${THEN_STEP} })`],
  ['テストに、Given と When のステップだけが、この順にある', `it('t', () => { ${GIVEN_STEP}; ${WHEN_STEP} })`],
  ['テストに、When・Given・Then のステップが、この順にある', `it('t', () => { ${WHEN_STEP}; ${GIVEN_STEP}; ${THEN_STEP} })`],
  ['テストが、同じファイルの関数だけを呼び出している', CALL_RUN_CASE],
  ['テストが、ほかのファイルの関数 runCase だけを呼び出している', `import { runCase } from './cases.js'\n${CALL_RUN_CASE}`],
])

// ESLint が表示する報告の文。キーは、報告の意味を記載した step の文
const REPORTS: ReadonlyMap<string, string> = new Map([
  ['題 unknown_tool がインタフェース定義書に無いこと', 'describe の題 \'unknown_tool\' が定義書の name に無い'],
  ['題が文字列で記載されていないこと', 'describe の題が文字列のリテラルでない'],
  ['説明の文が無いこと', 'テストの本体の先頭で await explains(\'…\') を呼んでいない'],
  ['説明の文の位置が本体の先頭でないこと', 'explains を、本体の先頭の verifies・explains の並びの外で呼んでいる'],
  ['説明の文が文字列で記載されていないこと', 'explains に、空でない文字列かテンプレートリテラルを渡していない'],
  ['不足しているステップとして、Then', 'missing Then step'],
  ['不足しているステップとして、Given・When・Then', 'missing Given, When and Then steps'],
  ['ステップの順序が When・Given・Then になっていること', 'steps out of order: When, Given, Then; expected Given, When, Then'],
  ['行の値に置き換えられないキーが「$nameだと」であること', '題の $\'nameだと\' がキーとして読めない'],
])

function definitionNames(): string {
  return readFileSync(DEFINITIONS, 'utf8')
}

// 報告が 1 件で、その報告に text があることを確認する
function assertOnlyReport(world: LivingDocumentsWorld, text: string): void {
  assert.deepEqual(world.lintMessages.map(message => message.includes(text)), [true], `報告: ${world.lintMessages.join('\n')}`)
}

function reportText(meaning: string): string {
  const text = REPORTS.get(meaning)
  assert.ok(text !== undefined, `「${meaning}」の報告の文が無い`)
  return text
}

Given(/^規則 `([^`]+)` が有効になっている$/u, function (this: LivingDocumentsWorld, rule: string) {
  const config = CONFIGS[rule]
  assert.ok(config, `規則 ${rule} の設定が無い`)
  this.lintConfig = [config()]
})

Given(/^インタフェース定義書に、ツール (\w+) が(ある|無い)$/u, function (this: LivingDocumentsWorld, name: string, presence: string) {
  assert.equal(definitionNames().includes(`"name": "${name}"`), presence === 'ある', `定義書: ${definitionNames()}`)
  this.lintConfig = [describeTitleConfig([DEFINITIONS])]
})

Given(/^いちばん外側の `describe` の題が、(\w+) になっている$/u, function (this: LivingDocumentsWorld, title: string) {
  this.lintCode = `describe('${title}', () => {})`
})

Given(/^表の行ごとに繰り返すテストの題が、「(.+)」になっている$/u, function (this: LivingDocumentsWorld, title: string) {
  this.lintCode = `it.for(rows)('${title}', () => {})`
})

for (const [state, code] of CODES) {
  Given(literal(state), function (this: LivingDocumentsWorld) {
    this.lintCode = code
  })
}

Given(literal('その関数の中に、Given・When・Then のステップが、この順にある'), function (this: LivingDocumentsWorld) {
  this.lintCode = `function runCase(row) { ${GIVEN_STEP}; ${WHEN_STEP}; ${THEN_STEP} }\n${this.lintCode}`
})

When(literal('開発者が、テストのファイルを ESLint で検査する'), function (this: LivingDocumentsWorld) {
  assert.notEqual(this.lintCode, '', '検査するテストのコードが無い')
  const linter = new Linter({ cwd: PROJECT_ROOT })
  this.lintMessages = linter.verify(this.lintCode, [...this.lintConfig], { filename: path.join(PROJECT_ROOT, TEST_FILE) }).map(({ ruleId, message }) => `${String(ruleId)}: ${message}`)
})

Then(literal('何も報告されない'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(this.lintMessages, [])
})

Then(/^(.+?) ?だけが報告される$/u, function (this: LivingDocumentsWorld, meaning: string) {
  assertOnlyReport(this, reportText(meaning))
})

Then(literal('説明の文の位置が本体の先頭でないことが報告される'), function (this: LivingDocumentsWorld) {
  const expected = reportText('説明の文の位置が本体の先頭でないこと')
  assert.ok(this.lintMessages.some(message => message.includes(expected)), `報告: ${this.lintMessages.join('\n')}`)
})

Then(literal('不足しているステップとして、Given・When・Then が報告される'), function (this: LivingDocumentsWorld) {
  assertOnlyReport(this, reportText('不足しているステップとして、Given・When・Then'))
})

Then(/^中を確認できない関数として、(\w+) の名前が報告に含まれる$/u, function (this: LivingDocumentsWorld, name: string) {
  assertOnlyReport(this, `; cannot read function '${name}' in this file`)
})
