import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import { failureLog, resultOf } from './mcp-release-repository.ts'
import type { CiWorld } from './world.ts'

// 複数の種類の対象に共通する、終了の結果と表示の step

// 失敗の終了コード。1 以外で失敗する Scenario では、Given が決める
export const FAILURE_STATUS = 'FAILURE_STATUS'

Then(/^(?:リリースの処理|npm への公開|開発版の公開|npm パッケージの添付|脆弱性の確認|開発版の保管|リリース版の作成|テストレポートの作成)が失敗する$/, function (this: CiWorld) {
  assert.equal(resultOf(this).status, Number(this.values.get(FAILURE_STATUS) ?? '1'), failureLog(resultOf(this).output))
})

Then(/^(?:リリースの処理|npm への公開|開発版の公開|npm パッケージの添付|脆弱性の確認|開発版の保管|リリース版の作成|テストレポートの作成)が正常に終了する$/, function (this: CiWorld) {
  assert.equal(resultOf(this).status, 0, failureLog(resultOf(this).output))
})

Then(/^「([^」]+)」が表示される$/, function (this: CiWorld, message: string) {
  assert.ok(resultOf(this).output.includes(message), resultOf(this).output)
})
