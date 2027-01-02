// session-finish。マージされた PR の Issue を閉じる。
import { z } from 'zod'

import { CommandExit } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { FAILURE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/failure.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { parseReference } from '@pecot/workflow-core/commands-shared/pr-reference.js'
import { closeIssuesOfPullRequest, requireMergedPullRequest } from '@pecot/workflow-core/commands-shared/session-finish-remote.js'

import { serverHost } from '../infra/server-host.js'

export const SESSION_FINISH_INPUT = z.strictObject({
  pr_ref: z.string(),
})

/**
マージされた PR の Issue を閉じる。GitHub のエラーで閉じられない Issue があれば、残りの Issue を処理した後に、失敗の終了コードで終了する
*/
export async function runSessionFinish(input: Readonly<z.output<typeof SESSION_FINISH_INPUT>>, io: CommandIo): Promise<number> {
  const out = createOutput(false, io)
  const host = serverHost()
  const reference = parseReference(input.pr_ref, undefined, out)
  const merged = await requireMergedPullRequest(out, host, reference)
  const failed = await closeIssuesOfPullRequest(out, host, merged)
  if (failed.length === 0) return 0
  out.error(`could not close ${failed.map(number => `#${String(number)}`).join(', ')}; see the warnings above, then close the Issues or re-run this job`)
  throw new CommandExit(FAILURE_EXIT_CODE, 'partial-failure')
}
