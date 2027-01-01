// シナリオの PR のマージ。マージの後の実行が作成されるまで待つ
import { unmetCreationConditions } from '../domain/merge-runs.js'
import type { GithubRequests } from './github-requests.js'
import { listRuns } from './workflow-runs.js'

const POLL = 20 * 1000
const LIMIT = 45 * 60 * 1000

export interface PullMergeOptions {
  readonly github: GithubRequests
  readonly repository: string
  /**
  マージで開始するワークフローの、拡張子を除いたファイル名
  */
  readonly workflow: string
  /**
  マージの後に、実行が作成されるイベント
  */
  readonly events: readonly string[]
  /**
  シナリオの Issue と PR の題に含まれる文字列
  */
  readonly titlePrefix: string
  /**
  1 つ目の PR と同じ状態の、新しい PR を作成し、番号を返す
  */
  readonly prepare: () => Promise<number>
  /**
  テストの結果に添付する
  */
  readonly attach: (text: string) => void
  /**
  CI のログに出力する
  */
  readonly log: (text: string) => void
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly now?: () => number
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
PR をマージし、マージの後の実行が作成されるまで待つ
*/
export async function mergePull(options: PullMergeOptions, pull: number): Promise<void> {
  const { github, repository, workflow, events, titlePrefix, now = Date.now } = options
  const { sleep = async (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds)) } = options
  const deadline = now() + LIMIT
  github.gh(['pr', 'merge', String(pull), '-R', repository])
  for (;;) {
    const found = github.send(`repos/${repository}/pulls/${String(pull)}`, 'GET')
    const merged = isRecord(found) && typeof found['merged_at'] === 'string' ? found['merged_at'] : undefined
    const head = isRecord(found) && isRecord(found['head']) ? String(found['head']['ref']) : ''
    const runs = merged === undefined ? [] : events.flatMap(event => listRuns(github, repository, `${workflow}.yml`, event, Date.parse(merged))).filter(run => run.displayTitle.includes(titlePrefix))
    const unmet = unmetCreationConditions(runs, { mergedAt: merged, events, headBranch: head })
    if (unmet.length === 0) return
    if (now() >= deadline) throw new Error(unmet.join('、'))
    await sleep(POLL)
  }
}
