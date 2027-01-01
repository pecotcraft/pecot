import { severity, Severity } from 'allure-js-commons'
import { describe, expect, it } from 'vitest'

import { verifies } from '../../../src/vitest/verifies.js'

describe('結果', () => {
  it('通る', () => {
    expect(1).toBe(1)
  })

  it('落ちる', () => {
    expect(1).toBe(2)
  })

  it('本体で skip する', (context) => {
    context.skip()
  })

  it('振る舞いの項目の ID を指定する', async (context) => {
    await verifies(context, 'SM-ONE-02')
  })

  it('テストに段階を書く', async () => {
    await severity(Severity.TRIVIAL)
  })
})
