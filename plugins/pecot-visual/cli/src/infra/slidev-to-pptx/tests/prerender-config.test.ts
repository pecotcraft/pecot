/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { prerenderConfig, type PrerenderConfig, type PrerenderTarget, type WaitStrategy } from '../prerender-config.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('prerenderConfig', () => {
  it('prerenderConfig に、対象・既定の待機方法・倍率が設定されている', async () => {
    await explains('プリレンダの設定値（`prerenderConfig`）のテストです。`targets` が 1 件以上あり、既定の待機方法が `fixed` で、`deviceScaleFactor` と `pptxImageScale` が正の数であることを確認します。')
    const config = givenStepSync('プリレンダの設定値がある', () => prerenderConfig)
    const summary = whenStepSync('対象の数・既定の待機方法・倍率を取り出す', () => ({
      targetCount: config.targets.length,
      waitType: config.defaultWaitStrategy.type,
      deviceScaleFactor: config.deviceScaleFactor,
      pptxImageScale: config.pptxImageScale,
    }))
    thenStepSync('対象が 1 件以上あり、待機方法が fixed で、倍率が正の数になる', () => {
      expect(summary.targetCount).toBeGreaterThan(0)
      expect(summary.waitType).toBe('fixed')
      expect(summary.deviceScaleFactor).toBeGreaterThan(0)
      expect(summary.pptxImageScale).toBeGreaterThan(0)
    })
  })

  it('すべての対象が selector を持ち、待機方法を指定した対象の種別は selectorState か fixed のどちらかになる', async () => {
    await explains('`prerenderConfig.targets` の各要素のテストです。すべての対象が文字列の `selector` を持ち、`waitStrategy` を指定した対象の `type` が `selectorState` か `fixed` のいずれかであることを確認します。')
    const targets = givenStepSync('プリレンダの対象の一覧がある', () => prerenderConfig.targets)
    const inspected = whenStepSync('各対象の selector と待機方法を取り出す', () => targets.map(target => ({ selector: target.selector, waitStrategy: target.waitStrategy })))
    thenStepSync('各対象の selector が文字列で、待機方法の種別が fixed か selectorState になる', () => {
      for (const target of inspected) {
        expect(typeof target.selector).toBe('string')
        if (target.waitStrategy) {
          expect(['fixed', 'selectorState']).toContain(target.waitStrategy.type)
        }
      }
    })
  })

  it('PrerenderTarget・WaitStrategy・PrerenderConfig の値を作ると、入れた selector・type・倍率のままになる', async () => {
    await explains('設定の型（`PrerenderTarget`・`WaitStrategy`・`PrerenderConfig`）に沿った値を作成した場合のテストです。作成した値の `selector`・`type`・`deviceScaleFactor` が、指定した値のまま取得できることを確認します。')
    const { target, sel, config } = givenStepSync('設定の型に沿った値がある', () => {
      const target: PrerenderTarget = { selector: '.foo' }
      const fixed: WaitStrategy = { type: 'fixed', delay: 100 }
      const sel: WaitStrategy = { type: 'selectorState', selector: '.x', state: 'detached' }
      const config: PrerenderConfig = {
        targets: [target],
        defaultWaitStrategy: fixed,
        deviceScaleFactor: 2,
        pptxImageScale: 1,
      }
      return { target, sel, config }
    })
    const read = whenStepSync('作った値の selector・type・倍率を取り出す', () => ({ selector: target.selector, type: sel.type, deviceScaleFactor: config.deviceScaleFactor }))
    thenStepSync('入れた selector・type・倍率のままになる', () => {
      expect(read).toEqual({ selector: '.foo', type: 'selectorState', deviceScaleFactor: 2 })
    })
  })
})
