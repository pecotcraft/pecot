/**
@module-tag component
*/
import type { RuntimeMessage } from 'allure-js-commons/sdk'
import { getGlobalTestRuntime, MessageHolderTestRuntime, setGlobalTestRuntime } from 'allure-js-commons/sdk/runtime'
import type { SyncTestRuntime } from 'allure-js-commons/sdk/runtime'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'
import { runRuleCase } from '../src/vitest/rule-tester.js'
import { givenStep, thenStep, whenStep } from '../src/vitest/step.js'

testFeature('LIVING_DOCS-COMMAND-LINT')

// allure-js-commons 3.15.0 の sync の型（undefined を含む）は、exactOptionalPropertyTypes の下で TestRuntime に合わない。
class HolderRuntime extends MessageHolderTestRuntime {
  override get sync(): SyncTestRuntime {
    const sync = super.sync
    if (sync === undefined) throw new Error('MessageHolderTestRuntime に sync が無い')
    return sync
  }
}

interface Recorded {
  readonly error?: unknown
  readonly steps: readonly { readonly name: string, readonly status: string | undefined }[]
}

// runtime を差し替えて runRuleCase を動かし、step の名前と終了の状態を返す。差し替えの間の step はテストの step にならないので、Given・When・Then の step はこの外で書く。
async function recorded(body: () => unknown): Promise<Recorded> {
  const previous = getGlobalTestRuntime()
  const runtime = new HolderRuntime()
  setGlobalTestRuntime(runtime)
  vi.stubEnv('NX_TASK_TARGET_TARGET', 'test')
  try {
    await runRuleCase('sample-rule', 'invalid', 'ケースの題', body)
    return { steps: stepsOf(runtime.messages()) }
  }
  catch (error) {
    return { error, steps: stepsOf(runtime.messages()) }
  }
  finally {
    vi.unstubAllEnvs()
    setGlobalTestRuntime(previous)
  }
}

function stepsOf(messages: readonly RuntimeMessage[]): Recorded['steps'] {
  const names: string[] = []
  const steps: { name: string, status: string | undefined }[] = []
  for (const message of messages) {
    if (message.type === 'step_start') names.push(message.data.name)
    else if (message.type === 'step_stop') steps.push({ name: names.shift() ?? '', status: message.data.status })
  }
  return steps
}

// Given の step で、例外を投げる本体と、例外を投げない本体を作る。
function throwing(error: Error): () => never {
  return () => {
    throw error
  }
}

function passing(): number {
  return 0
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('runRuleCase', () => {
  it('ケースとの比較が失敗すると、When を成功、Then を失敗で終了し、同じ例外を投げる', async () => {
    await explains('RuleTester の 1 つのケースを動かす `runRuleCase` のテストです。ケースとの比較で例外が発生した場合に、When の step を成功、Then の step を失敗の状態で終了し、同じ例外を再度発生させることを確認します。')
    const thrown = new Error('ケースとの比較が失敗した')
    const body = await givenStep('ケースとの比較で例外を投げる本体がある', () => throwing(thrown))
    const result = await whenStep('テストスイートの中で、本体を渡して runRuleCase を呼び出す', () => recorded(body))
    await thenStep('Given と When を成功、Then を失敗で終了し、同じ例外を投げる', () => {
      expect(result.error).toBe(thrown)
      expect(result.steps.map(entry => entry.name)).toEqual([
        'Given: 規則 `sample-rule` の違反のあるコードのケースがある',
        'When: 規則でコードを解析し、結果をケースと比較する',
        'Then: ケースに書いたエラーを、種類と位置のとおりに報告する',
      ])
      expect(result.steps.map(entry => entry.status)).toEqual(['passed', 'passed', 'broken'])
    })
  })

  it('ケースとの比較が成功すると、3 つの step を成功で終了する', async () => {
    await explains('RuleTester の 1 つのケースを動かす `runRuleCase` のテストです。ケースとの比較で例外が発生しない場合に、Given・When・Then の 3 つの step を成功の状態で終了することを確認します。')
    const body = await givenStep('ケースとの比較で例外を投げない本体がある', () => passing)
    const result = await whenStep('テストスイートの中で、本体を渡して runRuleCase を呼び出す', () => recorded(body))
    await thenStep('3 つの step を成功で終了し、例外を投げない', () => {
      expect(result).toEqual({ steps: [
        { name: 'Given: 規則 `sample-rule` の違反のあるコードのケースがある', status: 'passed' },
        { name: 'When: 規則でコードを解析し、結果をケースと比較する', status: 'passed' },
        { name: 'Then: ケースに書いたエラーを、種類と位置のとおりに報告する', status: 'passed' },
      ] })
    })
  })
})
