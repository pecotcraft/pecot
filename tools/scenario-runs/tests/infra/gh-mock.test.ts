/**
@module-tag component-integration
*/
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { ghMockFixture } from '../../src/infra/gh-mock.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-ALL-TEST')

describe('ghMockFixture', () => {
  it('順番を渡さないときは REST のパスの fixture を、渡すときは番号の付いた fixture を返す', async () => {
    await explains('mock の gh の fixture の場所のテストです。順番を渡さない場合は `<パス>.json` を、順番を渡す場合は `<パス>.<順番>.json` を返すことを確認します。')
    const mocks = givenStepSync('mock の github のディレクトリがある', () => '/mocks/github')
    const paths = whenStepSync('PR #21 の REST のパスの fixture の場所を求める', () => [
      ghMockFixture(mocks, 'repos/example-org/example-app/pulls/21'),
      ghMockFixture(mocks, 'repos/example-org/example-app/pulls/21', 2),
    ])
    thenStepSync('fixtures/gh-api の下の場所を返す', () => {
      expect(paths).toEqual([
        path.join('/mocks/github', 'fixtures', 'gh-api', 'repos/example-org/example-app/pulls/21.json'),
        path.join('/mocks/github', 'fixtures', 'gh-api', 'repos/example-org/example-app/pulls/21.2.json'),
      ])
    })
  })
})
