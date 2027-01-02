import assert from 'node:assert/strict'

import { Given, When } from '@cucumber/cucumber'

import { checkSlide } from './check.js'
import type { TextRulesWorld } from './world.js'

Given(/^スライドの(?:項目|本文)が、`(.+)` になっている$/, function (this: TextRulesWorld, text: string) {
  this.slideText = text
})

When('スライドの検査が、項目を text-rules で検査する', async function (this: TextRulesWorld) {
  await checkSlide(this, this.slideText, 'fragment')
})

When('スライドの検査が、本文を text-rules で検査する', async function (this: TextRulesWorld) {
  await checkSlide(this, this.slideText, 'markdown')
})

When('スライドの検査が、同じ文書を text-rules で検査する', async function (this: TextRulesWorld) {
  const [document] = this.targets
  assert.ok(document !== undefined, '文書を作成する Given の step が実行されていない')
  await checkSlide(this, this.read(document), 'markdown')
})
