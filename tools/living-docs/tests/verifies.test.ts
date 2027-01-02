/**
@module-tag component
*/
import { describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { verifies } from '../src/vitest/verifies.js'
import type { AnnotatingContext } from '../src/vitest/verifies.js'
import { givenStepSync, thenStepSync, whenStep } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

interface FakeContext {
  readonly context: AnnotatingContext
  readonly annotate: Mock<AnnotatingContext['annotate']>
}

// verifies が使うのは annotate だけなので、それだけを持つテストダブルを渡す。
function fakeContext(): FakeContext {
  const annotate = vi.fn<AnnotatingContext['annotate']>()
  return { context: { annotate }, annotate }
}

describe('verifies', () => {
  it('ID を渡すと、annotate に、ID と種類 verifies を渡す', async () => {
    await explains('テストと振る舞いの項目を結び付ける `verifies` のテストです。ID を渡した場合に、vitest の `annotate` が、その ID と種類 `verifies` で 1 回呼び出されることを確認します。')
    const { context, annotate } = givenStepSync('annotate の呼び出しを記録するテストの文脈がある', () => fakeContext())
    await whenStep('ID を渡して verifies を呼び出す', () => verifies(context, 'SM-ONE-02'))
    thenStepSync('ID と種類 verifies を渡して annotate を 1 回呼び出す', () => {
      expect(annotate.mock.calls).toEqual([['SM-ONE-02', 'verifies']])
    })
  })
})
