import { beforeAll, expect, it } from 'vitest'

import { testFeature } from '../../../src/vitest/test-feature.js'

testFeature('CI-WORKFLOW-RELEASE')

beforeAll(() => {
  throw new Error('beforeAll で落とす')
})

it('beforeAll の後に動く', () => {
  expect(1).toBe(1)
})
