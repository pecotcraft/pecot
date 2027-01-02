/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { githubRequests } from '../../src/infra/github-requests.js'
import { mergePull } from '../../src/infra/pull-merge.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { fakeMerges, FIRST_PULL, MERGE_REPOSITORY, MERGE_TITLE, MERGE_WORKFLOW } from '../_helpers/fake-merges.js'
import type { FakeMerges, MergePlan } from '../_helpers/fake-merges.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

const SUCCEEDED: MergePlan = { queuedAfter: 1, mergedAfter: 2, runsAfter: { pull_request: 0, issues: 0 } }

interface Merged {
  readonly error: string | undefined
  readonly logged: readonly string[]
  readonly attached: readonly string[]
}

async function merge(merges: FakeMerges, events: readonly string[] = ['pull_request']): Promise<Merged> {
  const logged: string[] = []
  const attached: string[] = []
  const options = {
    github: githubRequests({ run: merges.run }),
    repository: MERGE_REPOSITORY,
    workflow: MERGE_WORKFLOW,
    events,
    titlePrefix: MERGE_TITLE,
    prepare: merges.create,
    attach: (text: string) => {
      attached.push(text)
    },
    log: (text: string) => {
      logged.push(text)
    },
    sleep: merges.sleep,
    now: merges.now,
  }
  try {
    await mergePull(options, await merges.create())
    return { error: undefined, logged, attached }
  }
  catch (error) {
    return { error: String(error), logged, attached }
  }
}

describe('mergePull', () => {
  it.for<{ readonly name: string, readonly plan: MergePlan }>([
    { name: 'マージから 14 分後に PR がマージされる', plan: { ...SUCCEEDED, mergedAfter: 14 } },
    { name: 'マージから 4 分後に実行が作成される', plan: { ...SUCCEEDED, runsAfter: { pull_request: 4 } } },
  ])('$name とき、PR を作成し直さずに終了する', async ({ plan }) => {
    await explains('シナリオの PR をマージし、ワークフローの実行の作成を待つ関数のテストです。上限の時間の前に実行が作成される場合に、1 つ目の PR だけをマージすることを確認します。')
    const merges = givenStepSync('上限の前に実行が作成される PR を用意する', () => fakeMerges([plan]))
    const merged = await whenStep('PR をマージする', () => merge(merges))
    thenStepSync('PR は 1 つだけで、何も出力しない', () => {
      expect(merges.created()).toBe(1)
      expect(merged).toEqual({ error: undefined, logged: [], attached: [] })
    })
  })

  it('1 つ目の PR の実行だけが遅れて作成されても、2 つ目の PR の実行とは判定せずに失敗する', async () => {
    await explains('シナリオの PR をマージし、ワークフローの実行の作成を待つ関数のテストです。1 つ目の PR の実行が、2 つ目の PR のマージより遅れて作成された場合は、2 つ目の PR の実行と判定しないことを確認します。')
    const merges = givenStepSync('実行の作成が 8 分遅れる PR と、実行の無い PR を用意する', () => fakeMerges([{ ...SUCCEEDED, runsAfter: { pull_request: 8 } }, { ...SUCCEEDED, runsAfter: {} }]))
    const merged = await whenStep('PR をマージする', () => merge(merges))
    thenStepSync('2 つ目の PR の実行が無いことを理由に失敗する', () => {
      expect(merged.error).toContain(`PR #${String(FIRST_PULL + 1)}`)
      expect(merged.error).toContain('マージと実行の作成が完了しませんでした')
      expect(merged.logged).toHaveLength(2)
    })
  })

  it('issues の実行だけが作成されないと、新しい PR でマージをやり直す', async () => {
    await explains('シナリオの PR をマージし、ワークフローの実行の作成を待つ関数のテストです。`pull_request` と `issues` の両方を待つ場合は、片方の実行が無い PR でも、マージをやり直すことを確認します。')
    const merges = givenStepSync('issues の実行の無い PR と、両方の実行のある PR を用意する', () => fakeMerges([{ ...SUCCEEDED, runsAfter: { pull_request: 0 } }, SUCCEEDED]))
    const merged = await whenStep('PR をマージする', () => merge(merges, ['pull_request', 'issues']))
    thenStepSync('不足しているイベントをテストの結果だけに添付し、2 つ目の PR で成功する', () => {
      expect(merged.error).toBeUndefined()
      expect(merged.logged).toEqual([])
      expect(merged.attached).toEqual([expect.stringContaining('マージ以後の issues の実行がありません')])
      expect(merges.isClosed(FIRST_PULL)).toBe(false)
    })
  })

  it('PR を閉じる直前にマージされていると、PR を閉じずに実行の作成を待つ', async () => {
    await explains('シナリオの PR をマージし、ワークフローの実行の作成を待つ関数のテストです。上限の 15 分の直後に PR がマージされた場合は、その PR を閉じず、作成し直しもしないことを確認します。')
    const merges = givenStepSync('チェックの状態の読み取りの間にマージされる PR を用意する', () => fakeMerges([{ ...SUCCEEDED, mergedAfter: 15.1, readMinutes: 0.2 }]))
    const merged = await whenStep('PR をマージする', () => merge(merges))
    thenStepSync('1 つ目の PR だけで成功する', () => {
      expect(merged).toEqual({ error: undefined, logged: [], attached: [] })
      expect(merges.created()).toBe(1)
      expect(merges.isClosed(FIRST_PULL)).toBe(false)
    })
  })

  it('マージキューに追加されないと、追加の時刻を「なし」と出力する', async () => {
    await explains('マージされない PR の状態を出力する処理のテストです。マージキューに追加された記録が無い場合は、「なし」と出力することを確認します。')
    const merges = givenStepSync('マージキューに追加されない PR と、マージされる PR がある', () => fakeMerges([{}, SUCCEEDED]))
    const merged = await whenStep('PR をマージする', () => merge(merges))
    thenStepSync('追加の時刻と、完了したチェックの実行を出力する', () => {
      expect(merged.logged).toEqual([expect.stringContaining('マージキューへの追加: なし')])
      expect(merged.logged[0]).toMatch(/codeql\.yml の実行: .*pull_request, completed/u)
    })
  })

  it('マージされない PR の状態を読み取れなくても、新しい PR でマージをやり直す', async () => {
    await explains('マージされない PR の状態を出力する処理のテストです。GitHub が timeline とチェックの読み取りにエラーを返す場合も、マージのやり直しを続行することを確認します。')
    const merges = givenStepSync('状態の読み取りが 404 になる PR と、マージされる PR がある', () => fakeMerges([{ isUnreadable: true }, SUCCEEDED]))
    const merged = await whenStep('PR をマージする', () => merge(merges))
    thenStepSync('読み取れない理由を出力し、2 つ目の PR で成功する', () => {
      expect(merged.error).toBeUndefined()
      expect(merged.logged).toEqual([expect.stringMatching(/マージキューへの追加: 取得できません（.*404/u)])
    })
  })
})
