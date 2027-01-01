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

function unfinishedRuns(runs: readonly TriggeredRun[]): readonly string[] {
  return runs.filter(run => run.status !== 'completed').map(run => `実行 ${String(run.id)} が完了していません`)
}

/**
PR の作成で開始した実行がすべて完了するまでの、満たしていない条件。空なら待機を終了できる。
runs には、PR の作成以後の実行を渡す
*/
export function unmetOpenConditions(runs: readonly TriggeredRun[]): readonly string[] {
  const missing = runs.some(run => run.event === 'pull_request') ? [] : ['PR の作成以後の pull_request の実行がありません']
  return [...missing, ...unfinishedRuns(runs)]
}

/**
PR の作成とマージで開始した実行がすべて完了するまでの、満たしていない条件。空なら待機を終了できる。
runs には、PR の作成以後の実行を渡す
*/
export function unmetMergeConditions(runs: readonly TriggeredRun[], mergedAt: string | undefined): readonly string[] {
  if (mergedAt === undefined) return ['PR がマージされていません']
  const merged = Date.parse(mergedAt)
  const missing = MERGE_EVENTS.filter(event => runs.every(run => run.event !== event || Date.parse(run.createdAt) < merged))
  return [
    ...missing.map(event => `マージ以後の ${event} の実行がありません`),
    ...unfinishedRuns(runs),
  ]
}

/**
ブランチの名前で PR を区別できる実行
*/
export interface BranchRun extends TriggeredRun {
  readonly headBranch: string
}

export interface MergedPull {
  readonly mergedAt: string | undefined
  readonly headBranch: string
  /**
  マージの後に、実行が作成されるイベント
  */
  readonly events: readonly string[]
}

/**
マージの後に、イベントごとの実行が作成されるまでの、満たしていない条件。実行の完了は条件にしない。空なら待機を終了できる
*/
export function unmetCreationConditions(runs: readonly BranchRun[], pull: MergedPull): readonly string[] {
  const { mergedAt, headBranch, events } = pull
  if (mergedAt === undefined) return ['PR がマージされていません']
  const merged = Date.parse(mergedAt)
  // issues の実行の head_branch は既定のブランチなので、pull_request の実行だけをブランチで選ぶ
  const isCreated = (event: string): boolean => runs.some(run => run.event === event && Date.parse(run.createdAt) >= merged && (event !== 'pull_request' || run.headBranch === headBranch))
  return events.filter(event => !isCreated(event)).map(event => `マージ以後の ${event} の実行がありません`)
}
