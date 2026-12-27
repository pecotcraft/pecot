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

const PROJECT_ROOT = path.join(REPO_ROOT, 'libs/living-docs')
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

function definitionNames(): string {
  return readFileSync(DEFINITIONS, 'utf8')
}

Given(/^規則 `([^`]+)` を有効にしている$/u, function (this: LivingDocumentsWorld, rule: string) {
  const config = CONFIGS[rule]
  assert.ok(config, `規則 ${rule} の設定が無い`)
  this.lintConfig = [config()]
})

Given(/^規則の設定の `generated\.json` が、名前が `([^`]+)` のツールを持つ$/u, function (this: LivingDocumentsWorld, name: string) {
  assert.ok(definitionNames().includes(`"name": "${name}"`), `定義書に ${name} が無い`)
  this.lintConfig = [describeTitleConfig([DEFINITIONS])]
})

Given(/^規則の設定の `generated\.json` が、名前が `([^`]+)` のツールを持たない$/u, function (this: LivingDocumentsWorld, name: string) {
  assert.ok(!definitionNames().includes(`"name": "${name}"`), `定義書に ${name} がある`)
  this.lintConfig = [describeTitleConfig([DEFINITIONS])]
})

When(literal('開発者が、次のテストのファイルを ESLint で検査する'), function (this: LivingDocumentsWorld, documentString: string) {
  const linter = new Linter({ cwd: PROJECT_ROOT })
  this.lintMessages = linter.verify(documentString, [...this.lintConfig], { filename: path.join(PROJECT_ROOT, TEST_FILE) }).map(({ ruleId, message }) => `${String(ruleId)}: ${message}`)
})

Then(literal('何も報告しない'), function (this: LivingDocumentsWorld) {
  assert.deepEqual(this.lintMessages, [])
})

Then(/^(?:`([^`]+)` |「(.+)」)を含む報告が 1 件ある$/u, function (this: LivingDocumentsWorld, code: string | undefined, quoted: string | undefined) {
  const expected = code ?? quoted ?? ''
  assert.deepEqual(this.lintMessages.map(message => message.includes(expected)), [true], `報告: ${this.lintMessages.join('\n')}`)
})

Then(/^「(.+)」を含む報告がある$/u, function (this: LivingDocumentsWorld, expected: string) {
  assert.ok(this.lintMessages.some(message => message.includes(expected)), `報告: ${this.lintMessages.join('\n')}`)
})
