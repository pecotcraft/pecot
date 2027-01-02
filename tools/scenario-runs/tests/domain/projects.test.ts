/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { featureProject, featuresDirectory, isRunRecord, recordPath, scenarioProject } from '../../src/domain/projects.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

describe('recordPath', () => {
  it('1 回の実行の記録は、runs の下の .feature の名前のディレクトリの、実行の日時・commit・シナリオの識別子から決まる名前にする', async () => {
    await explains('記録のファイルのパスのテストです。`runs/<.feature の名前>/` の下に、実行の日時・commit の先頭 7 桁・シナリオの識別子の番号を `-` でつないだ JSON を返すことを確認します。')
    const features = givenStepSync('features の直下と下のディレクトリに .feature がある', () => ['p/features/w-help.feature', 'p/features/sub/plan.feature'])
    const paths = whenStepSync('記録のパスを求める', () => features.map(feature => recordPath(feature, '@scenario-w-help-012', '2026-12-08T09:12:08.000Z', '0123456789')))
    thenStepSync('runs の下の実行ごとの名前になる', () => {
      expect(paths).toEqual([
        'p/features/runs/w-help/20261208T091208000Z-0123456-012.json',
        'p/features/sub/runs/plan/20261208T091208000Z-0123456-012.json',
      ])
    })
  })

  it('開発ツールのシナリオの記録の名前には、要件とシナリオの番号を含める', async () => {
    await explains('開発ツールのシナリオの記録のパスのテストです。要件の番号の異なる 2 つのシナリオの記録に、別の名前を使用することを確認します。')
    const ids = givenStepSync('要件の番号だけが異なる 2 つのシナリオがある', () => ['@SCENARIO_RUNS-COMMAND-EVAL-001-001', '@SCENARIO_RUNS-COMMAND-EVAL-002-001'])
    const paths = whenStepSync('記録のパスを求める', () => ids.map(id => recordPath('p/features/scenario-runs-command-eval.feature', id, '2026-12-08T09:12:08.000Z', '0123456789')))
    thenStepSync('要件の番号で、名前を区別できる', () => {
      expect(paths).toEqual([
        'p/features/runs/scenario-runs-command-eval/20261208T091208000Z-0123456-001-001.json',
        'p/features/runs/scenario-runs-command-eval/20261208T091208000Z-0123456-002-001.json',
      ])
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
      expect(found.plugin).toBe('plugins/pecot-coordinator/features')
      expect(found.library).toBe('tools/scenario-runs/features')
      const projects = ['pecot-workflow', 'pecot-visual', 'pecot-tools', 'pecot-coordinator', 'pecot-actions', 'scenario-runs', 'ci'].join('・')
      expect(found.other).toBe(`シナリオを持つ project ではありません: workflow-core（${projects}）`)
    })
  })
})

describe('featureProject', () => {
  it.each([
    { case: '拡張子が .feature でない', feature: 'plugins/pecot-workflow/features/a.md' },
    { case: 'features の外', feature: 'plugins/pecot-workflow/cli/tests/cuj/a.feature' },
    { case: 'シナリオを持たない project', feature: 'libs/workflow-core/features/a.feature' },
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
    const features = givenStepSync('pecot-workflow と scenario-runs の .feature がある', () => ['plugins/pecot-workflow/features/sub/w-help.feature', 'tools/scenario-runs/features/scenario-runs-command-eval.feature'])
    const projects = whenStepSync('project を求める', () => features.map(feature => featureProject(feature)?.project))
    thenStepSync('それぞれの project を返す', () => {
      expect(projects).toEqual(['pecot-workflow', 'scenario-runs'])
    })
  })
})

describe('isRunRecord', () => {
  it('features の下の runs の下のファイルだけを記録のファイルとする', async () => {
    await explains('記録のファイルの判定のテストです。`features/` の下の `runs/` の下のファイルの場合に記録のファイルとし、ほかの `runs/` の下のファイルの場合に記録のファイルとしないことを確認します。')
    const files = givenStepSync('runs の下のファイルがいくつかある', () => ['p/features/runs/a/x.json', 'p/features/sub/runs/b/x.json', 'p/tests/runs/c/x.json', 'p/features/runs/a.json'])
    const judged = whenStepSync('記録のファイルかを判定する', () => files.map(file => isRunRecord(file)))
    thenStepSync('features の下の runs の下だけが記録のファイルになる', () => {
      expect(judged).toEqual([true, true, false, false])
    })
  })
})
