// gh の実行の再送。回数と間隔は GitHub のクライアントと同じにする。
import { MAX_RETRIES, retryDelayMilliseconds } from '@pecot/workflow-core/infra/github/client.js'
import { waitSince } from '@pecot/workflow-core/infra/github/mutation-interval.js'
import type { ProcessResult } from '@pecot/workflow-core/infra/process-run.js'

const TRANSIENT_FAILURE = /HTTP 5\d\d|error connecting to|connection (?:refused|reset)|timeout|unexpected EOF/iu

/**
gh の失敗が、GitHub の一時的なエラーか接続の失敗か
*/
export function isTransientGhFailure(result: Readonly<Pick<ProcessResult, 'exitCode' | 'stderr'>>): boolean {
  return result.exitCode !== 0 && TRANSIENT_FAILURE.test(result.stderr)
}

/**
gh を実行し、一時的な失敗なら最大 3 回再送する。再送の前に isCompleted を呼び出し、変更が完了していれば、再送せずに成功とする
*/
export async function runGhWithRetries(run: () => Promise<ProcessResult>, isCompleted?: () => Promise<boolean>): Promise<ProcessResult> {
  let result = await run()
  for (let retryCount = 0; retryCount < MAX_RETRIES && isTransientGhFailure(result); retryCount += 1) {
    await waitSince(performance.now(), retryDelayMilliseconds(retryCount))
    if (await isCompleted?.() === true) return { ...result, exitCode: 0 }
    result = await run()
  }
  return result
}
