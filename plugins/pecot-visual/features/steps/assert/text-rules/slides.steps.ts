import assert from 'node:assert/strict'

import { Given, When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { checkSlide } from './check.js'
import { CHECK_STEP, stateOf } from './state.js'

Given(/^スライドの(?:項目|本文)が、`(.+)` になっている$/, function (this: World, text: string) {
  const state = stateOf(this)
  state.slideText = text
})

When('スライドの検査が、項目を text-rules で検査する', CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  await checkSlide(state, state.slideText, 'fragment')
})

When('スライドの検査が、本文を text-rules で検査する', CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  await checkSlide(state, state.slideText, 'markdown')
})

When('スライドの検査が、同じ文書を text-rules で検査する', CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  const [document] = state.targets
  assert.ok(document !== undefined, '文書を作成する Given の step が実行されていない')
  await checkSlide(state, state.read(document), 'markdown')
})
