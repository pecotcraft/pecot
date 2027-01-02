/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import type {
  PipelineError,
  PipelineResult,
  PipelineTiming,
  SlideStep,
} from '../types.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('SlideStep 型', () => {
  it('clickStep に null と数値を入れると、入れた値のまま保持する', async () => {
    await explains('スライドの変換単位を表す `SlideStep` 型のテストです。`clickStep` に `null` と数値を入れた場合に、どちらも入れた値のまま保持されることを確認します。')
    const [a, b] = givenStepSync('clickStep が null の変換単位と、数値の変換単位がある', (): [SlideStep, SlideStep] => [
      // eslint-disable-next-line unicorn/no-null -- clickStep 未指定の表現
      { slideNumber: 1, clickStep: null, url: 'http://localhost/1' },
      { slideNumber: 5, clickStep: 3, url: 'http://localhost/5?clicks=3' },
    ])
    const clickSteps = whenStepSync('2 つの変換単位の clickStep を読み取る', () => [a.clickStep, b.clickStep])
    thenStepSync('入れた値のまま、null と 3 になっている', () => {
      expect(clickSteps[0]).toBeNull()
      expect(clickSteps[1]).toBe(3)
    })
  })
})

describe('PipelineError 型', () => {
  it('level に slide と element を入れると、入れた値のまま保持する', async () => {
    await explains('変換のエラーを表す `PipelineError` 型のテストです。`level` に `slide` と `element` を入れた場合に、入れた値のまま保持され、`element` では `selector` も読み取れることを確認します。')
    const [slide, element] = givenStepSync('level が slide のエラーと、element のエラーがある', (): [PipelineError, PipelineError] => [
      { level: 'slide', slideNumber: 2, message: 'failed' },
      {
        level: 'element',
        slideNumber: 3,
        selector: '.foo',
        message: 'oops',
      },
    ])
    const read = whenStepSync('2 つのエラーの level と selector を読み取る', () => ({ slideLevel: slide.level, elementSelector: element.selector }))
    thenStepSync('level は入れた値のままで、element のエラーの selector も読み取れる', () => {
      expect(read.slideLevel).toBe('slide')
      expect(read.elementSelector).toBe('.foo')
    })
  })
})

describe('PipelineTiming / PipelineResult 型', () => {
  it('PipelineResult は、PipelineTiming と errors・warnings の配列を保持する', async () => {
    await explains('変換の結果を表す `PipelineResult` 型のテストです。`timing`・`errors`・`warnings` を指定した結果を作成した場合に、スライドごとの時間と警告の件数が読み取れることを確認します。')
    const result: PipelineResult = givenStepSync('timing・errors・warnings を指定した変換の結果がある', () => {
      const timing: PipelineTiming = {
        total: 1,
        scan: 0.1,
        phase1: 0.5,
        phase2: 0.4,
        perSlide: { '1': 0.2, '2/1': 0.3 },
      }
      return {
        success: true,
        slideCount: 2,
        slidesDirectory: '/abs/out/slides',
        errors: [],
        warnings: ['css timed out'],
        timing,
      }
    })
    const read = whenStepSync('結果のスライドごとの時間と警告を読み取る', () => ({ perSlide: result.timing.perSlide['1'], warnings: result.warnings }))
    thenStepSync('スライドごとの時間が読み取れ、警告は 1 件になっている', () => {
      expect(read.perSlide).toBe(0.2)
      expect(read.warnings).toHaveLength(1)
    })
  })
})
