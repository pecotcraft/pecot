import type { RuntimeMessage } from 'allure-js-commons/sdk'
import { getGlobalTestRuntime, MessageHolderTestRuntime, setGlobalTestRuntime } from 'allure-js-commons/sdk/runtime'
import type { SyncTestRuntime, TestRuntime } from 'allure-js-commons/sdk/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { explains } from '../src/vitest/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { testFeature } from '../src/vitest/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

// allure-js-commons 3.15.0 の sync の型（undefined を含む）は、exactOptionalPropertyTypes の下で TestRuntime に合わない。
class HolderRuntime extends MessageHolderTestRuntime {
  override get sync(): SyncTestRuntime {
    const sync = super.sync
    if (sync === undefined) throw new Error('MessageHolderTestRuntime に sync が無い')
    return sync
  }
}

function featuresOf(messages: readonly RuntimeMessage[]): string[] {
  return messages
    .flatMap(message => message.type === 'metadata' ? message.data.labels ?? [] : [])
    .filter(label => label.name === 'feature')
    .map(label => label.value)
}

describe('testFeature', () => {
  let holder = new HolderRuntime()
  let original: TestRuntime | undefined

  function restoreRuntime(): void {
    if (original !== undefined) setGlobalTestRuntime(original)
    original = undefined
  }

  // target を NX_TASK_TARGET_TARGET に設定した実行で testFeature を呼び、登録された beforeEach が送る内容だけを holder に記録する。
  function register(target: string): void {
    beforeEach(() => {
      holder = new HolderRuntime()
      original = getGlobalTestRuntime()
      setGlobalTestRuntime(holder)
    })
    vi.stubEnv('NX_TASK_TARGET_TARGET', target)
    testFeature('CI-WORKFLOW-RELEASE')
    vi.unstubAllEnvs()
    beforeEach(restoreRuntime)
  }

  afterEach(restoreRuntime)

  describe('nx のテストスイートの中', () => {
    register('test-lib')

    it('テストごとに、機能の識別子を feature のラベルとして Allure に 1 つだけ送る', async () => {
      await explains('nx のテストスイートの中で実行した場合（`NX_TASK_TARGET_TARGET` が設定されている場合）に、指定した機能の識別子を Allure へ 1 つだけ送信することを確認します。')
      const messages = givenStepSync('testFeature を呼んだファイルのテストが始まるときに、Allure へ送った内容がある', () => holder.messages())
      const features = whenStepSync('feature のラベルの値を読む', () => featuresOf(messages))
      thenStepSync('指定した機能の識別子が 1 つだけある', () => {
        expect(features).toEqual(['CI-WORKFLOW-RELEASE'])
      })
    })
  })

  describe('nx のテストスイートの外', () => {
    register('')

    it('機能の識別子を Allure に送らない', async () => {
      await explains('nx のテストスイートの外で実行した場合（`NX_TASK_TARGET_TARGET` が空の場合）に、Allure へ機能の識別子を送信しないことを確認します。')
      const messages = givenStepSync('testFeature を呼んだファイルのテストが始まるときに、Allure へ送った内容がある', () => holder.messages())
      const features = whenStepSync('feature のラベルの値を読む', () => featuresOf(messages))
      thenStepSync('feature のラベルが無い', () => {
        expect(features).toEqual([])
      })
    })
  })
})
