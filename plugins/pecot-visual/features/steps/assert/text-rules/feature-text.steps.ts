import { Given } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { sentence as redundant } from '../../../../../../libs/text-rules/tests/helpers/strings.js'
import { DOUBLED_PHRASE, LONG } from './sentences.js'
import { stateOf } from './state.js'

const FILE = 'sample.feature'

Given('.feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, `Feature: 名前\n\n  Scenario: ${DOUBLED_PHRASE}\n    Given 前提がある\n`)
})

Given('.feature の 4 行目の step に、101 字の文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, `Feature: 名前\n\n  Scenario: 短い名前\n    Given ${LONG}\n`)
})

Given('.feature の 2 行目の Feature の説明に、冗長な表現がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, `Feature: 名前\n  ${redundant}\n\n  Scenario: 短い名前\n    Given 前提がある\n`)
})

Given('.feature の 4 行目のコメントに、冗長な表現がある', function (this: World) {
  const state = stateOf(this)
  state.editTarget(text => text.replace('  Scenario:', () => `  # ${redundant}\n  Scenario:`))
})

Given('.feature の doc string に、101 字の文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, `Feature: 名前\n\n  Scenario: 短い名前\n    When 利用者が次の依頼を送る\n      """\n      ${LONG}\n      """\n`)
})

Given('.feature の表のセルに、101 字の文がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, `Feature: 名前\n\n  Scenario: 短い名前\n    Given 次の値がある\n      | 値 |\n      | ${LONG} |\n`)
})

Given('Feature の行が無く、Scenario の行から始まる .feature がある', function (this: World) {
  const state = stateOf(this)
  state.writeTarget(FILE, 'Scenario: 短い名前\n  Given 前提がある\n')
})
