// レート制限のエラーの後に要求を送信しないことを、要求の位置ごとに確認するテストが共有する準備。
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { RunningGithub } from './action-case.js'
import { remainingRequests, requestLabels } from './github-rules.js'

export const WAIT_SECONDS = 120
const LIMITED = { status: 403, headers: { 'retry-after': String(WAIT_SECONDS) }, body: { message: 'You have exceeded a secondary rate limit. Please wait a few minutes before you try again.' } }

/**
position 件目（0 から数える）の要求にだけレート制限のエラーを返し、ほかの要求には rules のとおりに応答する。
エラーの後の要求にも応答するので、送信されれば記録に残る
*/
function limitedAt(rules: readonly ResponseRule[], position: number): readonly ResponseRule[] {
  return [...rules, remainingRequests()].map(({ match, times, respond }) => ({
    match,
    times,
    isOptional: true,
    respond: (requests) => {
      if (requests.length === position + 1) return LIMITED
      return typeof respond === 'function' ? respond(requests) : respond
    },
  }))
}

export interface LimitedRun {
  /**
  エラーを受信した要求
  */
  readonly rejected: string | undefined
  /**
  エラーの後に送信した要求
  */
  readonly later: readonly string[]
  readonly code: number
  readonly stderr: string
}

export interface CaseRun {
  readonly github: RunningGithub
  readonly code: number
  readonly stderr: string
}

/**
エラーの後に次の要求を送信したか、再実行の案内を出力して失敗しなかった実行
*/
export function notStopped(runs: readonly LimitedRun[]): readonly LimitedRun[] {
  return runs.filter(run => run.later.length > 0 || run.code !== 1 || !run.stderr.includes('error: GitHub API rate limit reached'))
}

/**
エラーの無い実行で要求の件数を数え、要求の位置ごとに、その要求にエラーを返す実行の結果を返す
*/
export async function runLimitedAtEach(rules: () => readonly ResponseRule[], run: (rules: readonly ResponseRule[]) => Promise<CaseRun>): Promise<readonly LimitedRun[]> {
  const normal = await run(rules())
  if (normal.code !== 0) throw new Error(`エラーの無い実行が失敗しました: ${normal.stderr}`)
  const results: LimitedRun[] = []
  for (const position of normal.github.requests().keys()) {
    const { github, code, stderr } = await run(limitedAt(rules(), position))
    const labels = requestLabels(github.requests())
    results.push({ rejected: labels.at(position), later: labels.slice(position + 1), code, stderr })
  }
  return results
}
