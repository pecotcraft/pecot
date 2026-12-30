/**
ワークフローの実行のうち、待機の終了の判定に使う値。createdAt は GitHub が返す ISO 8601 の日時
*/
export interface TriggeredRun {
  readonly id: number
  readonly event: string
  readonly status: string
  readonly createdAt: string
}

const MERGE_EVENTS: readonly string[] = ['pull_request', 'issues']

/**
PR の作成とマージで開始した実行がすべて完了するまでの、満たしていない条件。空なら待機を終了できる。
runs には、PR の作成以後の実行を渡す
*/
export function unmetMergeConditions(runs: readonly TriggeredRun[], mergedAt: string | undefined): readonly string[] {
  if (mergedAt === undefined) return ['PR がマージされていません']
  const merged = Date.parse(mergedAt)
  const missing = MERGE_EVENTS.filter(event => runs.every(run => run.event !== event || Date.parse(run.createdAt) < merged))
  const running = runs.filter(run => run.status !== 'completed')
  return [
    ...missing.map(event => `マージ以後の ${event} の実行がありません`),
    ...running.map(run => `実行 ${String(run.id)} が完了していません`),
  ]
}
