import assert from 'node:assert/strict'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { lintAll, sentence } from '../../tests/helpers/strings.js'
import { DOUBLED_PHRASE, LONG } from './sentences.js'
import type { TextRulesWorld } from './world.js'

const DOUBLED_JOSHI = `Feature: 名前\n\n  Scenario: ${DOUBLED_PHRASE}\n    Given 前提がある\n`

Given('.feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある', function (this: TextRulesWorld) {
  this.featureText = DOUBLED_JOSHI
})

Given('.feature の Given の step に、101 字の文がある', function (this: TextRulesWorld) {
  this.featureText = `Feature: 名前\n\n  Scenario: 短い名前\n    Given ${LONG}\n`
})

Given('Feature の説明の行と、# で始まるコメントの行に、それぞれ違反がある', function (this: TextRulesWorld) {
  this.featureText = `Feature: 名前\n  ${sentence}\n\n  # ${sentence}\n  Scenario: 短い名前\n    Given 前提がある\n`
})

Given('step の doc string に、101 字の文がある', function (this: TextRulesWorld) {
  this.featureText = `Feature: 名前\n\n  Scenario: 短い名前\n    When 利用者が次の依頼を送る\n      """\n      ${LONG}\n      """\n`
})

Given('step の表のセルに、101 字の文がある', function (this: TextRulesWorld) {
  this.featureText = `Feature: 名前\n\n  Scenario: 短い名前\n    Given 次の値がある\n      | 値 |\n      | ${LONG} |\n`
})

When('その .feature を文の規則にかける', async function (this: TextRulesWorld, file: string) {
  try {
    this.hits = await lintAll(this.featureText, path.extname(file.trim()))
  }
  catch (error) {
    this.error = error
  }
})

Then('3 行目の、2 つ目の「も」の桁で no-doubled-joshi の違反が報告される', function (this: TextRulesWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits.filter(hit => hit.ruleId === 'no-doubled-joshi'), [{ ruleId: 'no-doubled-joshi', line: 3, column: 18 }])
})

Then('その step の行で sentence-length の違反が報告される', function (this: TextRulesWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits.filter(hit => hit.ruleId === 'sentence-length').map(hit => hit.line), [4])
})

Then('2 つの行のそれぞれで違反が報告される', function (this: TextRulesWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits.filter(hit => hit.ruleId === 'ja-no-redundant-expression').map(hit => [hit.line, hit.column]), [[2, 3], [4, 5]])
})

Then('違反は報告されない', function (this: TextRulesWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits, [])
})
