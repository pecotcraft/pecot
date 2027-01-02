/**
@module-tag component-integration
*/
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { buildTargetInputs } from '../../src/infra/nx.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../..')

describe('buildTargetInputs', () => {
  it('build-cli の無い project は build の入力を返し、どちらも無い project は何も返さない', async () => {
    await explains('nx の build の入力の読み取りのテストです。`build-cli` が無く `build` を持つ project の場合に `build` の入力を返し、どちらも持たない project の場合に何も返さないことを確認します。')
    const projects = givenStepSync('build だけを持つ workflow-core と、どちらも持たない pecot-coordinator がある', () => ['workflow-core', 'pecot-coordinator'])
    const files = whenStepSync('build の入力を問い合わせる', () => projects.map(project => buildTargetInputs(REPOSITORY_ROOT, project)))
    thenStepSync('build の入力と、何も無いことを返す', () => {
      expect(files[0]).toEqual(expect.arrayContaining(['libs/workflow-core/package.json']))
      expect(files[1]).toBeUndefined()
    })
  })
})
