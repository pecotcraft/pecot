/**
@module-tag component
*/
import type { RuntimeMessage } from 'allure-js-commons/sdk'
import { getGlobalTestRuntime, MessageHolderTestRuntime, setGlobalTestRuntime } from 'allure-js-commons/sdk/runtime'
import type { SyncTestRuntime } from 'allure-js-commons/sdk/runtime'
import { afterEach, describe, expect, it, TestRunner, vi } from 'vitest'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'
import { givenStep, givenStepSync, step, stepInTest, stepSync, stepSyncInTest, thenStep, thenStepSync, whenStep, whenStepSync } from '../src/vitest/step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

// allure-js-commons 3.15.0 の sync の型（undefined を含む）は、exactOptionalPropertyTypes の下で TestRuntime に合わない。
class HolderRuntime extends MessageHolderTestRuntime {
  override get sync(): SyncTestRuntime {
    const sync = super.sync
    if (sync === undefined) throw new Error('MessageHolderTestRuntime に sync が無い')
    return sync
  }
}

interface Recorded<T> {
  readonly value?: T
  readonly error?: unknown
  readonly steps: readonly { readonly type: string, readonly name?: string, readonly status?: string }[]
}

// runtime を差し替えて body を動かし、送られた step の message を返す。差し替えの間の step はテストの step にならないので、Given・When・Then の step はこの外で書く。
// When の step の開始と終了は、差し替える前の runtime が受け取る。そのため、この関数は When の step の本体から呼んでよい。
async function recorded<T>(target: string, body: () => T | Promise<T>): Promise<Recorded<T>> {
  const previous = getGlobalTestRuntime()
  const runtime = new HolderRuntime()
  setGlobalTestRuntime(runtime)
  vi.stubEnv('NX_TASK_TARGET_TARGET', target)
  try {
    return { value: await body(), steps: stepMessages(runtime.messages()) }
  }
  catch (error) {
    return { error, steps: stepMessages(runtime.messages()) }
  }
  finally {
    vi.unstubAllEnvs()
    setGlobalTestRuntime(previous)
  }
}

function stepMessages(messages: readonly RuntimeMessage[]): Recorded<unknown>['steps'] {
  const steps: Recorded<unknown>['steps'][number][] = []
  for (const message of messages) {
    if (message.type === 'step_start') steps.push({ type: message.type, name: message.data.name })
    else if (message.type === 'step_stop') steps.push({ type: message.type, status: message.data.status })
  }
  return steps
}

// Given の step で、決まった値を返す本体と、例外を投げる本体を作る。
function returning<T>(value: T): () => T {
  return () => value
}

function throwing(error: Error): () => never {
  return () => {
    throw error
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('step', () => {
  it('テストスイートの中では、名前の付いた step を始めて閉じ、本体の値を返す', async () => {
    await explains('名前の付いた Allure の step を送る `step` のテストです。nx のテストスイートの中で呼んだ場合に、名前の付いた step を開始して終了し、本体の値を返すことを確認します。')
    const body = await givenStep('値 42 を返す本体がある', () => returning(Promise.resolve(42)))
    const result = await whenStep('テストスイートの中で、本体を渡して step を呼び出す', () => recorded('test', () => step('CLI を動かす', body)))
    await thenStep('step の開始と成功の終了を送り、本体の値を返す', () => {
      expect(result).toEqual({ value: 42, steps: [{ type: 'step_start', name: 'CLI を動かす' }, { type: 'step_stop', status: 'passed' }] })
    })
  })

  it('テストスイートの中で本体が投げると、step を失敗で閉じ、同じ例外を投げる', async () => {
    await explains('名前の付いた Allure の step を送る `step` のテストです。nx のテストスイートの中で本体が例外を発生させた場合に、step を失敗の状態で終了し、同じ例外を再度発生させることを確認します。')
    const thrown = new Error('本体が失敗した')
    const fail = await givenStep('例外を投げる本体がある', () => throwing(thrown))
    const result = await whenStep('テストスイートの中で、本体を渡して step を呼び出す', () => recorded('test', () => step('CLI を動かす', fail)))
    await thenStep('step を失敗で終了し、同じ例外を投げる', () => {
      expect(result).toEqual({ error: thrown, steps: [{ type: 'step_start', name: 'CLI を動かす' }, { type: 'step_stop', status: 'broken' }] })
    })
  })

  it('NX_TASK_TARGET_TARGET が空だと、step を送らずに本体の値を返す', async () => {
    await explains('名前の付いた Allure の step を送る `step` のテストです。nx のテストスイートの外（`NX_TASK_TARGET_TARGET` が空の場合）で呼んだ場合に、step を送信せず、本体の値だけを返すことを確認します。')
    const body = await givenStep('値を返す本体がある', () => returning('done'))
    const result = await whenStep('テストスイートの外で、本体を渡して step を呼び出す', () => recorded('', () => step('CLI を動かす', body)))
    await thenStep('step を送らずに、本体の値を返す', () => {
      expect(result).toEqual({ value: 'done', steps: [] })
    })
  })
})

describe('stepSync', () => {
  it('テストスイートの中では、名前の付いた step を始めて閉じ、本体の値をそのまま返す', async () => {
    await explains('名前の付いた Allure の step を送る `stepSync` のテストです。nx のテストスイートの中で呼んだ場合に、名前の付いた step を開始して終了し、本体の値をそのまま返すことを確認します。')
    const body = givenStepSync('値を返す本体がある', () => returning('ok'))
    const result = await whenStep('テストスイートの中で、本体を渡して stepSync を呼び出す', () => recorded('test', () => stepSync('規則にかける', body)))
    thenStepSync('step の開始と成功の終了を送り、本体の値を返す', () => {
      expect(result).toEqual({ value: 'ok', steps: [{ type: 'step_start', name: '規則にかける' }, { type: 'step_stop', status: 'passed' }] })
    })
  })

  it('テストスイートの中で本体が投げると、step を失敗で閉じ、同じ例外を投げる', async () => {
    await explains('名前の付いた Allure の step を送る `stepSync` のテストです。nx のテストスイートの中で本体が例外を発生させた場合に、step を失敗の状態で終了し、同じ例外を再度発生させることを確認します。')
    const thrown = new Error('本体が失敗した')
    const fail = givenStepSync('例外を投げる本体がある', () => throwing(thrown))
    const result = await whenStep('テストスイートの中で、本体を渡して stepSync を呼び出す', () => recorded('test', () => stepSync('規則にかける', fail)))
    thenStepSync('step を失敗で終了し、同じ例外を投げる', () => {
      expect(result).toEqual({ error: thrown, steps: [{ type: 'step_start', name: '規則にかける' }, { type: 'step_stop', status: 'broken' }] })
    })
  })

  it('NX_TASK_TARGET_TARGET が空だと、step を送らずに本体の値を返す', async () => {
    await explains('名前の付いた Allure の step を送る `stepSync` のテストです。nx のテストスイートの外（`NX_TASK_TARGET_TARGET` が空の場合）で呼んだ場合に、step を送信せず、本体の値だけを返すことを確認します。')
    const body = givenStepSync('値を返す本体がある', () => returning(7))
    const result = await whenStep('テストスイートの外で、本体を渡して stepSync を呼び出す', () => recorded('', () => stepSync('規則にかける', body)))
    thenStepSync('step を送らずに、本体の値を返す', () => {
      expect(result).toEqual({ value: 7, steps: [] })
    })
  })
})

// テストの外（beforeAll など）で呼んだときを作る。差し替えは recorded の中だけにする。
function outsideTest<T>(body: () => T): T {
  const current = vi.spyOn(TestRunner, 'getCurrentTest').mockReturnValue(undefined)
  try {
    return body()
  }
  finally {
    current.mockRestore()
  }
}

describe('stepInTest', () => {
  it('動いているテストの中では、名前の付いた step を始めて閉じ、本体の値を返す', async () => {
    await explains('補助が使う `stepInTest` のテストです。動いているテストの中で呼んだ場合に、`step` と同じく名前の付いた step を開始して終了し、本体の値を返すことを確認します。')
    const body = await givenStep('値 42 を返す本体がある', () => returning(Promise.resolve(42)))
    const result = await whenStep('動いているテストの中で、本体を渡して stepInTest を呼び出す', () => recorded('test', () => stepInTest('MCP のサーバにつなぐ', body)))
    await thenStep('step の開始と成功の終了を送り、本体の値を返す', () => {
      expect(result).toEqual({ value: 42, steps: [{ type: 'step_start', name: 'MCP のサーバにつなぐ' }, { type: 'step_stop', status: 'passed' }] })
    })
  })

  it('テストの外（beforeAll など）では、step を送らずに本体の値を返す', async () => {
    await explains('補助が使う `stepInTest` のテストです。`beforeAll` のようにテストの外で呼んだ場合に、step を送信せず、本体の値だけを返すことを確認します。')
    const body = await givenStep('値を返す本体がある', () => returning(Promise.resolve('done')))
    const result = await whenStep('テストの外で、本体を渡して stepInTest を呼び出す', () => recorded('test', () => outsideTest(() => stepInTest('MCP のサーバにつなぐ', body))))
    await thenStep('step を送らずに、本体の値を返す', () => {
      expect(result).toEqual({ value: 'done', steps: [] })
    })
  })
})

describe('stepSyncInTest', () => {
  it('動いているテストの中では、名前の付いた step を始めて閉じ、本体の値をそのまま返す', async () => {
    await explains('補助が使う `stepSyncInTest` のテストです。動いているテストの中で呼んだ場合に、`stepSync` と同じく名前の付いた step を開始して終了し、本体の値をそのまま返すことを確認します。')
    const body = givenStepSync('値を返す本体がある', () => returning('ok'))
    const result = await whenStep('動いているテストの中で、本体を渡して stepSyncInTest を呼び出す', () => recorded('test', () => stepSyncInTest('テーマを写す', body)))
    thenStepSync('step の開始と成功の終了を送り、本体の値を返す', () => {
      expect(result).toEqual({ value: 'ok', steps: [{ type: 'step_start', name: 'テーマを写す' }, { type: 'step_stop', status: 'passed' }] })
    })
  })

  it('テストの外（beforeAll など）では、step を送らずに本体の値を返す', async () => {
    await explains('補助が使う `stepSyncInTest` のテストです。`beforeAll` のようにテストの外で呼んだ場合に、step を送信せず、本体の値だけを返すことを確認します。')
    const body = givenStepSync('値を返す本体がある', () => returning(7))
    const result = await whenStep('テストの外で、本体を渡して stepSyncInTest を呼び出す', () => recorded('test', () => outsideTest(() => stepSyncInTest('テーマを写す', body))))
    thenStepSync('step を送らずに、本体の値を返す', () => {
      expect(result).toEqual({ value: 7, steps: [] })
    })
  })
})

const SCENARIO_STEPS = [
  { helper: 'givenStep', marker: 'Given', run: givenStep },
  { helper: 'whenStep', marker: 'When', run: whenStep },
  { helper: 'thenStep', marker: 'Then', run: thenStep },
] as const

const SCENARIO_SYNC_STEPS = [
  { helper: 'givenStepSync', marker: 'Given', run: givenStepSync },
  { helper: 'whenStepSync', marker: 'When', run: whenStepSync },
  { helper: 'thenStepSync', marker: 'Then', run: thenStepSync },
] as const

describe('シナリオの step の補助', () => {
  it.for(SCENARIO_STEPS)('$helper は、テストスイートの中で目印を付けた名前の step を始めて閉じ、本体の値を返す', async ({ helper, marker, run }) => {
    await explains(`シナリオの書式の \`${helper}\` のテストです。テストスイートの中で、名前の先頭に「${marker}: 」を付けた step を開始して終了し、本体の値を返すことを確認します。`)
    const body = await givenStep('値 42 を返す本体がある', () => returning(Promise.resolve(42)))
    const result = await whenStep('テストスイートの中で、本体を渡して補助を呼び出す', () => recorded('test', () => run('ボードに Issue が 2 件ある', body)))
    await thenStep('目印を付けた名前の step の開始と成功の終了を送り、本体の値を返す', () => {
      expect(result).toEqual({ value: 42, steps: [{ type: 'step_start', name: `${marker}: ボードに Issue が 2 件ある` }, { type: 'step_stop', status: 'passed' }] })
    })
  })

  it.for(SCENARIO_SYNC_STEPS)('$helper は、テストスイートの中で目印を付けた名前の step を始めて閉じ、本体の値をそのまま返す', async ({ helper, marker, run }) => {
    await explains(`シナリオの書式の \`${helper}\` のテストです。テストスイートの中で、名前の先頭に「${marker}: 」を付けた step を開始して終了し、本体の値をそのまま返すことを確認します。`)
    const body = givenStepSync('値を返す本体がある', () => returning('ok'))
    const result = await whenStep('テストスイートの中で、本体を渡して補助を呼び出す', () => recorded('test', () => run('規則にかける', body)))
    thenStepSync('目印を付けた名前の step の開始と成功の終了を送り、本体の値を返す', () => {
      expect(result).toEqual({ value: 'ok', steps: [{ type: 'step_start', name: `${marker}: 規則にかける` }, { type: 'step_stop', status: 'passed' }] })
    })
  })

  it.for(SCENARIO_STEPS)('$helper は、NX_TASK_TARGET_TARGET が空だと step を送らずに本体の値を返す', async ({ helper, run }) => {
    await explains(`シナリオの書式の \`${helper}\` のテストです。\`NX_TASK_TARGET_TARGET\` が空の場合に、step を送信せず、本体の値だけを返すことを確認します。`)
    const body = await givenStep('値を返す本体がある', () => returning('done'))
    const result = await whenStep('テストスイートの外で、本体を渡して補助を呼び出す', () => recorded('', () => run('ボードに Issue が 2 件ある', body)))
    await thenStep('step を送らずに、本体の値を返す', () => {
      expect(result).toEqual({ value: 'done', steps: [] })
    })
  })

  it.for(SCENARIO_SYNC_STEPS)('$helper は、NX_TASK_TARGET_TARGET が空だと step を送らずに本体の値を返す', async ({ helper, run }) => {
    await explains(`シナリオの書式の \`${helper}\` のテストです。\`NX_TASK_TARGET_TARGET\` が空の場合に、step を送信せず、本体の値だけを返すことを確認します。`)
    const body = givenStepSync('値を返す本体がある', () => returning(7))
    const result = await whenStep('テストスイートの外で、本体を渡して補助を呼び出す', () => recorded('', () => run('規則にかける', body)))
    thenStepSync('step を送らずに、本体の値を返す', () => {
      expect(result).toEqual({ value: 7, steps: [] })
    })
  })
})
