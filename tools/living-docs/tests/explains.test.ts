/**
@module-tag component
*/
import type { RuntimeMessage } from 'allure-js-commons/sdk'
import { getGlobalTestRuntime, MessageHolderTestRuntime, setGlobalTestRuntime } from 'allure-js-commons/sdk/runtime'
import type { SyncTestRuntime, TestRuntime } from 'allure-js-commons/sdk/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as subject from '../src/vitest/explains.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../src/vitest/step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

// allure-js-commons 3.15.0 の sync の型（undefined を含む）は、exactOptionalPropertyTypes の下で TestRuntime に合わない。
class HolderRuntime extends MessageHolderTestRuntime {
  override get sync(): SyncTestRuntime {
    const sync = super.sync
    if (sync === undefined) throw new Error('MessageHolderTestRuntime に sync が無い')
    return sync
  }
}

// テストスイートの中では、allure-vitest の expect も step を runtime に送るので、metadata の description だけを見る。
function descriptions(messages: readonly RuntimeMessage[]): string[] {
  const found: string[] = []
  for (const message of messages) {
    if (message.type !== 'metadata') continue
    if (message.data.description !== undefined) found.push(message.data.description)
  }
  return found
}

describe('explains', () => {
  let previous: TestRuntime | undefined

  // テスト自身の説明を本物の runtime に残してから差し替えるので、beforeEach でなく本体で呼ぶ。
  // When の step の開始と終了は、差し替える前の runtime が受け取る。そのため、差し替えは When の step の本体の中で行う。
  function holdRuntime(runtime: HolderRuntime): void {
    previous = getGlobalTestRuntime()
    setGlobalTestRuntime(runtime)
  }

  // step は本物の runtime とテストスイートの環境に戻してから書く。
  function restoreRuntime(): void {
    if (previous !== undefined) setGlobalTestRuntime(previous)
    previous = undefined
    vi.unstubAllEnvs()
  }

  afterEach(restoreRuntime)

  it('nx のテストスイートの中では、渡した説明を Allure に 1 つだけ送る', async () => {
    await explains('nx のテストスイートの中で実行した場合（`NX_TASK_TARGET_TARGET` が設定されている場合）に、渡した説明を Allure へ 1 つだけ送信することを確認します。')
    const runtime = givenStepSync('Allure へ送った内容を記録する runtime がある', () => new HolderRuntime())
    await whenStep('nx のテストスイートの中で、説明を渡して explains を呼び出す', async () => {
      holdRuntime(runtime)
      vi.stubEnv('NX_TASK_TARGET_TARGET', 'test')
      await subject.explains('説明の文です。')
      restoreRuntime()
    })
    thenStepSync('渡した説明を 1 つだけ送る', () => {
      expect(descriptions(runtime.messages())).toEqual(['説明の文です。'])
    })
  })

  it('NX_TASK_TARGET_TARGET が空の場合は、説明を Allure に送らない', async () => {
    await explains('nx のテストスイートの外で実行した場合（`NX_TASK_TARGET_TARGET` が空の場合）に、Allure へ説明を送信しないことを確認します。')
    const runtime = givenStepSync('Allure へ送った内容を記録する runtime がある', () => new HolderRuntime())
    await whenStep('nx のテストスイートの外で、説明を渡して explains を呼び出す', async () => {
      holdRuntime(runtime)
      vi.stubEnv('NX_TASK_TARGET_TARGET', '')
      await subject.explains('説明の文です。')
      restoreRuntime()
    })
    thenStepSync('説明を送らない', () => {
      expect(descriptions(runtime.messages())).toEqual([])
    })
  })
})
