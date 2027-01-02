/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { slideNumberOfStepIndex, stepIndexOf } from '../step-index.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('slideNumberOfStepIndex', () => {
  it('クリックのあるステップの値からも、元のスライド番号を返す', async () => {
    await explains('ステップの値からスライド番号を求める `slideNumberOfStepIndex` のテストです。スライド 2 のクリック 0 回・3 回と、スライド 12 のステップの値を渡した場合に、2・2・12 が返ることを確認します。')
    const indexes = givenStepSync('スライド 2 の 2 つのステップと、スライド 12 のステップの値がある', () => [
      stepIndexOf({ slideNumber: 2, clickStep: 0, url: '/2' }),
      stepIndexOf({ slideNumber: 2, clickStep: 3, url: '/2?clicks=3' }),
      stepIndexOf({ slideNumber: 12, clickStep: 1, url: '/12?clicks=1' }),
    ])
    const actual = whenStepSync('スライド番号を求める', () => indexes.map(index => slideNumberOfStepIndex(index)))
    thenStepSync('元のスライド番号が返る', () => {
      expect(actual).toStrictEqual([2, 2, 12])
    })
  })
})
