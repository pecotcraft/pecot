// aws_sso_login が始めた認証の状態の確認。awscli は起動しない。

import { z } from 'zod'

import { loginRegistry, type LoginRegistry } from '../../infra/sso/login-registry.js'
import { standardOutputSchema, toolOutputSchema } from '../output-schema.js'
import { limitOutput, toCallToolResult, type ExecutionResult } from '../result.js'
import { PROFILE_INPUT_SHAPE, toolOutputObject } from './_shared.js'
import {
  failureResult,
  OUTPUT_TRUNCATION_NOTE,
  profileOf,
  promptData,
  SSO_SESSION_OUTPUT_SHAPE,
  timedOutResult,
} from './_sso-shared.js'
import type { ToolModule } from './_tool-module.js'

const STATUS_OUTPUT = toolOutputObject('aws_sso_login_status', {
  ...SSO_SESSION_OUTPUT_SHAPE,
  output: z.string().optional()
    .describe('awscli output when the state is completed, only the beginning when it exceeds the limit'),
})

// 成功は state を必ず返す。
const STATUS_OUTPUT_SCHEMA = standardOutputSchema(toolOutputSchema(STATUS_OUTPUT, [['state']]))

/**
結果は外界の承認の進み具合で変わるので、openWorldHint を true にする。
*/
const STATUS_ANNOTATIONS = { readOnlyHint: true, openWorldHint: true }

function loginStatus(
  arguments_: Readonly<Record<string, unknown>>,
  registry: Readonly<LoginRegistry>,
): ExecutionResult {
  const session = registry.get(profileOf(arguments_))
  if (session === undefined) {
    return {
      ok: false,
      kind: 'invalid-input',
      detail: 'No SSO login in progress. Call aws_sso_login first',
      data: {},
    }
  }

  const base = { state: session.state }

  switch (session.state) {
    case 'pending': {
      return {
        ok: true,
        data: { ...promptData(session), ...base },
        message: 'Not approved yet. Approve at the given URL, then call again',
      }
    }
    case 'completed': {
      const limited = limitOutput(session.output)
      return {
        ok: true,
        data: { ...promptData(session), ...base, output: limited.text },
        message: 'SSO authentication completed'
          + (limited.truncated ? OUTPUT_TRUNCATION_NOTE : ''),
      }
    }
    case 'timed-out': {
      return timedOutResult(base)
    }
    case 'failed': {
      return failureResult(session, base)
    }
  }
}

export const tool: ToolModule = {
  name: 'aws_sso_login_status',
  order: 20,
  create: (options) => {
    // 既定のレジストリは、ハンドラの中でなく定義の作成時に決める。テストが渡したレジストリと共有のものが、呼び出しで混ざらないようにするため。
    const registry = options.loginRegistry ?? loginRegistry()
    return {
      name: 'aws_sso_login_status',
      config: {
        title: 'Get SSO login status',
        description: 'Returns the state (pending / completed / failed / timed-out) of the authorization started by aws_sso_login. '
          + 'Does not run awscli. completed means that the authorization finished; the credentials may have expired since then. '
          + 'To check that they are valid now, call aws_sts_get_caller_identity with the same profile',
        inputSchema: z.object({ ...PROFILE_INPUT_SHAPE }),
        outputSchema: STATUS_OUTPUT_SCHEMA,
        annotations: STATUS_ANNOTATIONS,
      },
      handler: (arguments_: Readonly<Record<string, unknown>>) =>
        Promise.resolve(toCallToolResult(loginStatus(arguments_, registry))),
    }
  },
}
