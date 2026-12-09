import { describe, expect, it } from 'vitest'

import { cujProject, evalProject, isRunRecord, pluginProject, recordPath } from '../../src/domain/projects.js'
import { explains } from '../_helpers/explains.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

describe('recordPath', () => {
  it('CUJ のテストは .feature の名前で、eval はケースのディレクトリの名前で、runs の下の JSON にする', async () => {
    await explains('記録のファイルのパスのテストです。CUJ のテストの場合は `.feature` を除いた名前、eval の場合はケースのディレクトリの名前で、同じディレクトリの `runs/` の下の JSON のパスを返すことを確認します。')
    const scenarios = givenStepSync('CUJ のテストと eval のケースがある', () => ({ cuj: 'p/tests/cuj/w-help.feature', eval: 'p/tests/evals/plan' }))
    const paths = whenStepSync('記録のパスを求める', () => [recordPath('cuj', scenarios.cuj), recordPath('eval', scenarios.eval)])
    thenStepSync('runs の下の名前の JSON になる', () => {
      expect(paths).toEqual(['p/tests/cuj/runs/w-help.json', 'p/tests/evals/runs/plan.json'])
    })
  })
})

describe('pluginProject', () => {
  it('プラグインの project の名前から tests の場所を返し、ほかの名前は一覧を添えて例外にする', async () => {
    await explains('プラグインの project の引き当てのテストです。プラグインの project の名前の場合に tests のパスを返し、ほかの名前の場合に選べる名前を含むエラーを投げることを確認します。')
    const names = givenStepSync('プラグインの名前とライブラリの名前がある', () => ({ plugin: 'pecot-coordinator', library: 'workflow-core' }))
    const found = whenStepSync('プラグインの名前を引き当てる', () => ({ tests: pluginProject(names.plugin).tests, library: thrownMessage(() => pluginProject(names.library)) }))
    thenStepSync('プラグインは tests を返し、ライブラリは例外にする', () => {
      expect(found.tests).toBe('plugins/pecot-coordinator/tests')
      expect(found.library).toBe('プラグインの project ではありません: workflow-core（pecot-workflow・pecot-visual・pecot-tools・pecot-coordinator）')
    })
  })
})

describe('cujProject', () => {
  it.each([
    { case: 'cuj の下の階層が深い', scenario: 'plugins/pecot-workflow/cli/tests/cuj/sub/a.feature' },
    { case: '拡張子が .feature でない', scenario: 'plugins/pecot-workflow/cli/tests/cuj/a.md' },
    { case: 'プラグインの tests の外', scenario: 'libs/workflow-core/tests/cuj/a.feature' },
  ])('CUJ のテストの置き場所でないパス（$case）は例外にする', async ({ scenario }) => {
    await explains('CUJ のテストのパスの確認のテストです。プラグインの tests の `cuj/` の直下の `.feature` でない場合に、置き場所を示すエラーを投げることを確認します。')
    const given = givenStepSync('置き場所の違うパスがある', () => scenario)
    const message = whenStepSync('プラグインを求める', () => thrownMessage(() => cujProject(given)))
    thenStepSync('置き場所を示すエラーを投げる', () => {
      expect(message).toBe(`CUJ のテストの .feature ではありません: ${scenario}（<プラグインの tests>/cuj/<名前>.feature）`)
    })
  })

  it('プラグインの tests の cuj の直下の .feature から、プラグインの project を返す', async () => {
    await explains('CUJ のテストのパスの確認のテストです。プラグインの tests の `cuj/` の直下の `.feature` の場合に、そのプラグインの project を返すことを確認します。')
    const scenario = givenStepSync('pecot-workflow の CUJ のテストがある', () => 'plugins/pecot-workflow/cli/tests/cuj/w-help.feature')
    const project = whenStepSync('プラグインを求める', () => cujProject(scenario))
    thenStepSync('pecot-workflow を返す', () => {
      expect(project.project).toBe('pecot-workflow')
    })
  })
})

describe('isRunRecord', () => {
  it('cuj と evals の runs の下のファイルだけを記録のファイルとする', async () => {
    await explains('記録のファイルの判定のテストです。`cuj/runs/` と `evals/runs/` の下のファイルの場合に記録のファイルとし、ほかの `runs/` の下のファイルの場合に記録のファイルとしないことを確認します。')
    const files = givenStepSync('runs の下のファイルがいくつかある', () => ['p/tests/cuj/runs/a.json', 'p/tests/evals/runs/b.json', 'p/tests/runs/c.json', 'p/tests/cuj/a.feature'])
    const judged = whenStepSync('記録のファイルかを判定する', () => files.map(file => isRunRecord(file)))
    thenStepSync('cuj と evals の runs の下だけが記録のファイルになる', () => {
      expect(judged).toEqual([true, true, false, false])
    })
  })
})

describe('evalProject', () => {
  it.each([
    { case: 'evals の下の階層が深い', scenario: 'plugins/pecot-workflow/cli/tests/evals/sub/plan' },
    { case: '実行の記録のディレクトリ', scenario: 'plugins/pecot-workflow/cli/tests/evals/runs' },
    { case: 'プラグインの tests の外', scenario: 'libs/workflow-core/tests/evals/plan' },
  ])('eval のケースの置き場所でないパス（$case）は例外にする', async ({ scenario }) => {
    await explains('eval のケースのパスの確認のテストです。プラグインの tests の `evals/` の直下のケースでない場合に、置き場所を示すエラーを投げることを確認します。')
    const given = givenStepSync('置き場所の違うパスがある', () => scenario)
    const message = whenStepSync('プラグインを求める', () => thrownMessage(() => evalProject(given)))
    thenStepSync('置き場所を示すエラーを投げる', () => {
      expect(message).toBe(`eval のケースのディレクトリではありません: ${scenario}（<プラグインの tests>/evals/<名前>）`)
    })
  })

  it('evals の直下のケースのディレクトリは、そのプラグインを返す', async () => {
    await explains('eval のケースのパスの確認のテストです。プラグインの tests の `evals/` の直下のディレクトリの場合に、そのプラグインの project を返すことを確認します。')
    const given = givenStepSync('pecot-workflow の eval のケースがある', () => 'plugins/pecot-workflow/cli/tests/evals/plan')
    const project = whenStepSync('プラグインを求める', () => evalProject(given))
    thenStepSync('pecot-workflow を返す', () => {
      expect(project.project).toBe('pecot-workflow')
    })
  })
})
