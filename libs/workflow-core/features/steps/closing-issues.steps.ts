import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import { resultOf } from './tool.js'
import { literal } from './world.js'
import type { CoreWorld } from './world.js'

Given(literal('リポジトリ `acme/demo` の PR の本文が、次の内容になっている'), function (this: CoreWorld, body: string) {
  this.pullRequest = { ...this.pullRequest, body }
})

Given(literal('PR の本文の、コードブロック・インラインコード・HTML コメントの中にだけ、`Closes #15` がある'), function (this: CoreWorld) {
  const body = ['```text', 'Closes #15', '```', '', 'インラインコードの `Closes #15` です。', '', '<!-- Closes #15 -->', ''].join('\n')
  this.pullRequest = { ...this.pullRequest, body }
})

Given(/^リポジトリ `acme\/demo` で、ブランチ `(.+)` から `main` への PR がマージされている$/, function (this: CoreWorld, head: string) {
  this.pullRequest = { ...this.pullRequest, head, base: 'main' }
})

Given(literal('PR の本文に Issue を閉じる語が無く、GitHub が PR に紐づけた Issue も無い'), function (this: CoreWorld) {
  // GitHub が PR に紐づけた Issue（closing_issues）は、tool.ts の呼び出しが空にしている
  this.pullRequest = { ...this.pullRequest, body: '変更の説明だけの本文です。\n' }
})

Then(literal('Issue の番号が 12 と 13 になる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [12, 13])
})

Then(literal('Issue の番号を 1 件も返さない'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), [])
})

Then(literal('閉じる Issue に 387 番が含まれる'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), new Set([387]))
})

Then(literal('閉じる Issue が 1 件も無い'), function (this: CoreWorld) {
  assert.deepEqual(resultOf(this), new Set())
})
