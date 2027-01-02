/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { timeouts, type OnlySlideSpec, type PipelineConfig } from '../config.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('timeouts', () => {
  it('Slidev の変換処理で使う固定のタイムアウト値を、定めた値のまま保持する', async () => {
    await explains('変換処理の設定 `timeouts` のテストです。`slidevReady`・`slideVisibility`・`fontsReady` などの各値が、定めた値と一致することを確認します。')
    const settings = givenStepSync('変換処理のタイムアウト設定が定義されている', () => timeouts)
    const values = whenStepSync('設定のすべての項目を読み出す', () => ({ ...settings }))
    thenStepSync('すべての項目が、定めた値と一致する', () => {
      expect(values).toStrictEqual({
        slidevReady: 30_000,
        scanStepNavigation: 5000,
        slideVisibility: 30_000,
        domToPptxInject: 30_000,
        slideRetryCount: 1,
        slideRetryDelay: 2000,
        cssAnimationSettle: 3000,
        iframeLoad: 5000,
        fontsReady: 5000,
        dataWaitfor: 15_000,
      })
    })
  })

  it('タイムアウトの値は、すべて 0 以上の有限の数になる', async () => {
    await explains('変換処理の設定 `timeouts` のテストです。すべての値が有限の数で、0 以上になることを確認します。')
    const settings = givenStepSync('変換処理のタイムアウト設定が定義されている', () => timeouts)
    const values = whenStepSync('設定のすべての値を読み出す', () => Object.values(settings))
    thenStepSync('すべての値が有限の数で、0 以上になる', () => {
      for (const value of values) {
        expect(Number.isFinite(value)).toBe(true)
        expect(value).toBeGreaterThanOrEqual(0)
      }
    })
  })
})

describe('PipelineConfig 型', () => {
  it('必須の項目をすべて指定した設定は、presDir と onlySlide が指定した値のままになる', async () => {
    await explains('変換処理の設定の型 `PipelineConfig` のテストです。必須の項目をすべて指定した場合に、`presDir` が指定した値で、`onlySlide` が `null` になることを確認します。')
    const config: PipelineConfig = givenStepSync('必須の項目をすべて指定した変換処理の設定がある', () => ({
      presDir: '/abs/pres',
      templatePath: 'dist',
      outputDir: 'pptx',
      slidePrefix: 'slide-',
      port: 3002,
      // eslint-disable-next-line unicorn/no-null -- onlySlide 未指定の表現
      onlySlide: null,
      concurrency: 4,
      logLevel: 'normal',
    }))
    const { presDir, onlySlide } = whenStepSync('設定の presDir と onlySlide を読み取る', () => config)
    thenStepSync('presDir は指定した値で、onlySlide は未指定を表す null になっている', () => {
      expect(presDir).toBe('/abs/pres')
      expect(onlySlide).toBeNull()
    })
  })

  it('onlySlide・onlySteps・skipPostprocess は、省略できる項目として受け付ける', async () => {
    await explains('変換処理の設定の型 `PipelineConfig` のテストです。`onlySlide`・`onlySteps`・`skipPostprocess` を指定した設定が作成でき、指定した値がそのまま読み取れることを確認します。')
    const config: PipelineConfig = givenStepSync('省略できる項目を指定した変換処理の設定がある', () => {
      const onlySlide: OnlySlideSpec = { slide: 5, click: 3 }
      return {
        presDir: '/abs',
        templatePath: 'dist',
        outputDir: 'pptx',
        slidePrefix: 'slide-',
        port: 3002,
        onlySlide,
        concurrency: 1,
        logLevel: 'verbose',
        skipPostprocess: true,
        onlySteps: [1, 2, 3],
      }
    })
    const read = whenStepSync('設定の onlySlide・skipPostprocess・onlySteps を読み取る', () => ({
      slide: config.onlySlide?.slide,
      skipPostprocess: config.skipPostprocess,
      onlySteps: config.onlySteps,
    }))
    thenStepSync('指定した値のまま読み取れる', () => {
      expect(read.slide).toBe(5)
      expect(read.skipPostprocess).toBe(true)
      expect(read.onlySteps).toStrictEqual([1, 2, 3])
    })
  })
})
