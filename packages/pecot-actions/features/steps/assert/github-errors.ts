// GitHub が返すエラーの応答のヘッダーを用意する step
import { Given, type World } from '@cucumber/cucumber'

import { errorReplyOf } from '../../support/github-errors.js'

const SECOND = 1000
const MINUTE = 60 * SECOND

function epochSeconds(milliseconds: number): string {
  return String(Math.floor(milliseconds / SECOND))
}

Given(/^エラーの応答が、(\d+) 秒の待機を指示している$/u, function (this: World, seconds: number) {
  errorReplyOf(this).headers.set('retry-after', () => String(seconds))
})

Given('エラーの応答に、待機の指示が無い', function (this: World) {
  if (errorReplyOf(this).headers.has('retry-after')) throw new Error('エラーの応答に retry-after があります')
})

Given(/^エラーの応答のレート制限の残りが (\d+) になっている$/u, function (this: World, remaining: number) {
  errorReplyOf(this).headers.set('x-ratelimit-remaining', () => String(remaining))
})

Given(/^エラーの応答のレート制限の解除の時刻が (\S+Z) になっている$/u, function (this: World, time: string) {
  errorReplyOf(this).headers.set('x-ratelimit-reset', () => epochSeconds(Date.parse(time)))
})

Given('エラーの応答のレート制限の解除の時刻が、エラーを受信した時刻の {int} 分後になっている', function (this: World, minutes: number) {
  errorReplyOf(this).headers.set('x-ratelimit-reset', sentAt => epochSeconds(sentAt + minutes * MINUTE))
})
