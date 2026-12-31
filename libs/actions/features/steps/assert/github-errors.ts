// GitHub が返すエラーの応答のヘッダーを用意する step
import { Given, type World } from '@cucumber/cucumber'

import { errorReplyOf } from '../../support/github-errors.js'

const SECOND = 1000
const MINUTE = 60 * SECOND

function epochSeconds(milliseconds: number): string {
  return String(Math.floor(milliseconds / SECOND))
}

Given(/^エラーの応答の `(retry-after|x-ratelimit-remaining)` が (\d+) になっている$/u, function (this: World, name: string, value: number) {
  errorReplyOf(this).headers.set(name, () => String(value))
})

Given('エラーの応答に `retry-after` が無い', function (this: World) {
  if (errorReplyOf(this).headers.has('retry-after')) throw new Error('エラーの応答に retry-after があります')
})

Given(/^エラーの応答の `x-ratelimit-reset` の時刻が (\S+Z) になっている$/u, function (this: World, time: string) {
  errorReplyOf(this).headers.set('x-ratelimit-reset', () => epochSeconds(Date.parse(time)))
})

Given(/^エラーの応答の `x-ratelimit-reset` の時刻が、エラーを受信した時刻の (\d+) 分後になっている$/u, function (this: World, minutes: number) {
  errorReplyOf(this).headers.set('x-ratelimit-reset', sentAt => epochSeconds(sentAt + minutes * MINUTE))
})
