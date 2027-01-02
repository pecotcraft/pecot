import { expect, it } from 'vitest'

import { testFeature } from '__SOURCE__/test-feature.js'

testFeature('__FEATURE__')

it('合計を返す', () => {
  expect(1 + 2).toBe(3)
})

it('差を返す', () => {
  expect(2 - 1).toBe(1)
})
