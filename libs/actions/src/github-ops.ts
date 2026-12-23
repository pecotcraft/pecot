// github-ops の action が起動する関数。inputs を文字列のまま本体に渡す。params の JSON は本体が読む。
import { setSecret } from '@actions/core'

import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'

import { GITHUB_OPS_INPUT, runGithubOps } from './commands/github-ops.js'
import { rawInput, runAction } from './entry.js'

export async function main(io?: CommandIo): Promise<number> {
  const attachToken = rawInput('attach-token')
  if (attachToken !== '') setSecret(attachToken)
  const privateKey = rawInput('private-key')
  if (privateKey !== '') setSecret(privateKey)
  return await runAction({ input: GITHUB_OPS_INPUT, run: runGithubOps }, {
    operation: rawInput('operation'),
    request_id: rawInput('request-id'),
    params: rawInput('params'),
    attach_token: attachToken,
    has_token: rawInput('token') !== '',
    client_id: rawInput('client-id'),
    private_key: privateKey,
    registered: rawInput('registered'),
  }, io)
}
