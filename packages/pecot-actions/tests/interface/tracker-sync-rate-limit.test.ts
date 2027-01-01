// tracker-sync のすべての source が、レート制限のエラーの後に要求を送信しないことを確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useIsolatedEnvironment } from '../../../../libs/workflow-core/tests/_helpers/environment.js'
import { useFakeDelay } from '../../../../libs/workflow-core/tests/_helpers/fake-delay.js'
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { startGithub } from '../_helpers/action-case.js'
import { explains } from '../_helpers/explains.js'
import { requestLabels } from '../_helpers/github-rules.js'
import { runLimitedAtEach } from '../_helpers/rate-limit-case.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { boardRules, createdTracker, freezeClock, prepareSync, runSync } from '../_helpers/tracker-sync-case.js'
import * as dependabot from '../_helpers/tracker-sync-dependabot-case.js'
import * as surface from '../_helpers/tracker-sync-issue-surface-case.js'
import * as security from '../_helpers/tracker-sync-security-case.js'
import { GRAPHQL_SCHEMA_URL } from '../../src/infra/issue-surface.js'

// 変更の要求の間隔の待機を、待たずに終える
vi.mock('node:timers/promises', async () => await import('../../../../libs/workflow-core/tests/_helpers/fake-delay.js'))

useIsolatedEnvironment()
useFakeDelay()

afterEach(() => {
  vi.unstubAllGlobals()
})

interface SourceCase {
  readonly name: string
  readonly source: string
  readonly rules: () => readonly ResponseRule[]
}

const WAITING = dependabot.pullRequest({ hasAutoMerge: false, kind: 'major' })
const existing = boardRules(5, { onlyIfEmpty: true })
const added = boardRules(9, { onlyIfEmpty: false })

const CASES: readonly SourceCase[] = [
  { name: 'Tracker を作成する security', source: 'security', rules: () => [...security.listings({ dependabot: [security.dependabotAlert(7)] }, []), createdTracker(9), ...added] },
  { name: 'Tracker を更新する security', source: 'security', rules: () => [...security.listings({ dependabot: [security.dependabotAlert(7)] }, [security.trackerIssue(5, security.trackerBody())]), security.patchedTracker(5), ...existing] },
  { name: 'Tracker を作成する dependabot', source: 'dependabot', rules: () => [...dependabot.listings([WAITING]), createdTracker(9), ...added] },
  { name: 'Tracker を更新する dependabot', source: 'dependabot', rules: () => [...dependabot.listings([WAITING], [dependabot.trackerIssue(5, dependabot.trackerBody([]))]), dependabot.patched(5), ...existing] },
  { name: 'Tracker を閉じる dependabot', source: 'dependabot', rules: () => [...dependabot.listings([], [dependabot.trackerIssue(5, dependabot.trackerBody([[2, 'Bump left-pad', 'success']]))]), dependabot.patched(5), dependabot.patched(5)] },
  { name: 'Tracker を作成する issue-surface', source: 'issue-surface', rules: () => [surface.trackers(), createdTracker(9), ...added] },
  { name: 'Tracker を更新する issue-surface', source: 'issue-surface', rules: () => [surface.trackers(surface.trackerIssue(5, surface.bodyOf([...surface.SNAPSHOT.items, surface.ADDED_B]))), surface.patched({}), ...existing] },
]

describe('tracker sync', () => {
  it.for(CASES)('$name のどの要求にレート制限のエラーが返っても、次の要求を送信せずに失敗する', async ({ source, rules }) => {
    await explains('`tracker-sync` のレート制限のテストです。正常な実行が送信する要求の 1 件ずつにレート制限のエラーを返し、どの場合も、後の要求を送信せずに終了コード 1 と再実行の案内を返すことを確認します。')
    givenStepSync('GHES の設定を持つ一時のリポと、公開スキーマの取得先を用意する', () => {
      freezeClock()
      prepareSync()
      surface.stubSchemas(surface.CHANGED)
    })
    const runs = await whenStep('エラーを返す要求を 1 件ずつ変えて、tracker-sync を呼び出す', async () => await runLimitedAtEach(rules, async (each) => {
      const github = await startGithub(each)
      const result = await runSync(source, source === 'issue-surface' ? { 'surface-file': surface.SURFACE_FILE } : {})
      return { ...result, github }
    }))
    await thenStep('どの実行も、エラーの後に要求を送信せず、終了コード 1 と再実行の案内を返す', () => {
      expect(runs.filter(run => run.later.length > 0 || run.code !== 1 || !run.stderr.includes('error: GitHub API rate limit reached'))).toEqual([])
      expect(runs.length).toBeGreaterThanOrEqual(rules().length)
    })
  })

  it.for([
    { name: '120 秒の待機の指示がある', headers: { 'retry-after': '120' }, time: '2026-11-09T12:02:00Z' },
    { name: '待機の指示が無い', headers: {}, time: '2026-11-09T12:01:00Z' },
  ])('公開スキーマの取得に、$name 429 が返ると、次の要求を送信せずに、再実行できる時刻を出力する', async ({ headers, time }) => {
    await explains('`issue-surface` の公開スキーマの取得のレート制限のテストです。取得先が状態コード 429 を返した場合に、REST API の定義と Issue の一覧の要求を送信せずに、再実行できる時刻を出力することを確認します。')
    const { github, requested } = await givenStep('公開スキーマの取得先が 429 を返す', async () => {
      freezeClock()
      prepareSync()
      const requested = surface.stubSchemas(surface.CHANGED, new Map([[GRAPHQL_SCHEMA_URL, new Response('Too Many Requests', { status: 429, headers })]]))
      return { github: await startGithub([]), requested }
    })
    const result = await whenStep('issue-surface を呼び出す', async () => await runSync('issue-surface', { 'surface-file': surface.SURFACE_FILE }))
    await thenStep('終了コード 1 で、時刻を出力し、ほかの要求を送信しない', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toContain(`error: GitHub API rate limit reached; the remaining requests were not sent; re-run this job after ${time}`)
      expect(requested).toEqual([GRAPHQL_SCHEMA_URL])
      expect(requestLabels(github.requests()).filter(label => label !== 'GET /rate_limit')).toEqual([])
    })
  })
})
