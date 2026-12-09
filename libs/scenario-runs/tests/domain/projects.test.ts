import { describe, expect, it } from 'vitest'

import { featureProject, featuresDirectory, isRunRecord, recordPath, scenarioProject } from '../../src/domain/projects.js'
import { explains } from '../_helpers/explains.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

describe('recordPath', () => {
  it('.feature の記録は、同じディレクトリの runs の下の、.feature を除いた名前の JSON にする', async () => {
    await explains('記録のファイルのパスのテストです。`.feature` の拡張子を除いた名前で、同じディレクトリの `runs/` の下の JSON のパスを返すことを確認します。')
    const features = givenStepSync('features の直下と下のディレクトリに .feature がある', () => ['p/tests/features/w-help.feature', 'p/tests/features/sub/plan.feature'])
    const paths = whenStepSync('記録のパスを求める', () => features.map(feature => recordPath(feature)))
    thenStepSync('runs の下の名前の JSON になる', () => {
      expect(paths).toEqual(['p/tests/features/runs/w-help.json', 'p/tests/features/sub/runs/plan.json'])
    })
  })
})

describe('scenarioProject', () => {
  it('シナリオを持つ project の名前から tests の場所を返し、ほかの名前は一覧を添えて例外にする', async () => {
    await explains('project の引き当てのテストです。シナリオを持つ project の名前の場合に tests のパスと features のディレクトリを返し、ほかの名前の場合に選べる名前を含むエラーを投げることを確認します。')
    const names = givenStepSync('プラグインと scenario-runs と、ほかのライブラリの名前がある', () => ({ plugin: 'pecot-coordinator', library: 'scenario-runs', other: 'workflow-core' }))
    const found = whenStepSync('名前を引き当てる', () => ({
      plugin: featuresDirectory(scenarioProject(names.plugin)),
      library: featuresDirectory(scenarioProject(names.library)),
      other: thrownMessage(() => scenarioProject(names.other)),
    }))
    thenStepSync('シナリオを持つ project は features を返し、ほかは例外にする', () => {
      expect(found.plugin).toBe('plugins/pecot-coordinator/tests/features')
      expect(found.library).toBe('libs/scenario-runs/tests/features')
      const projects = ['pecot-workflow', 'pecot-visual', 'pecot-tools', 'pecot-coordinator', 'scenario-runs'].join('・')
      expect(found.other).toBe(`シナリオを持つ project ではありません: workflow-core（${projects}）`)
    })
  })
})

describe('featureProject', () => {
  it.each([
    { case: '拡張子が .feature でない', feature: 'plugins/pecot-workflow/cli/tests/features/a.md' },
    { case: 'features の外', feature: 'plugins/pecot-workflow/cli/tests/cuj/a.feature' },
    { case: 'シナリオを持たない project', feature: 'libs/workflow-core/tests/features/a.feature' },
  ])('features の下の .feature でないパス（$case）は undefined を返す', async ({ feature }) => {
    await explains('.feature の project の引き当てのテストです。project の `features/` の下の `.feature` でない場合に、記録しない印の undefined を返すことを確認します。')
    const given = givenStepSync('置き場所の違うパスがある', () => feature)
    const project = whenStepSync('project を求める', () => featureProject(given))
    thenStepSync('undefined を返す', () => {
      expect(project).toBeUndefined()
    })
  })

  it('features の下の階層の深い .feature からも、その project を返す', async () => {
    await explains('.feature の project の引き当てのテストです。`features/` の下のディレクトリの `.feature` の場合も、その project を返すことを確認します。')
    const features = givenStepSync('pecot-workflow と scenario-runs の .feature がある', () => ['plugins/pecot-workflow/cli/tests/features/sub/w-help.feature', 'libs/scenario-runs/tests/features/eval.feature'])
    const projects = whenStepSync('project を求める', () => features.map(feature => featureProject(feature)?.project))
    thenStepSync('それぞれの project を返す', () => {
      expect(projects).toEqual(['pecot-workflow', 'scenario-runs'])
    })
  })
})

describe('isRunRecord', () => {
  it('features の下の runs の下のファイルだけを記録のファイルとする', async () => {
    await explains('記録のファイルの判定のテストです。`features/` の下の `runs/` の下のファイルの場合に記録のファイルとし、ほかの `runs/` の下のファイルの場合に記録のファイルとしないことを確認します。')
    const files = givenStepSync('runs の下のファイルがいくつかある', () => ['p/tests/features/runs/a.json', 'p/tests/features/sub/runs/b.json', 'p/tests/runs/c.json', 'p/tests/features/a.feature'])
    const judged = whenStepSync('記録のファイルかを判定する', () => files.map(file => isRunRecord(file)))
    thenStepSync('features の下の runs の下だけが記録のファイルになる', () => {
      expect(judged).toEqual([true, true, false, false])
    })
  })
})
