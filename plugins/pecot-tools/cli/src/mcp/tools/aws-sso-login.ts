// SSO 認証の開始。承認の完了は待たず、確認は aws_sso_login_status が行う。

import { z } from 'zod'

import { ensureAwscli } from '../../infra/awscli.js'
import { loginRegistry, type LoginRegistry, type SsoLoginSession } from '../../infra/sso/login-registry.js'
import { standardOutputSchema, toolOutputSchema } from '../output-schema.js'
import { toCallToolResult, type ExecutionResult } from '../result.js'
import { PROFILE_INPUT_SHAPE, toolOutputObject } from './_shared.js'
import { failureResult, profileOf, promptData, SSO_SESSION_OUTPUT_SHAPE, timedOutResult } from './_sso-shared.js'
import type { ToolModule } from './_tool-module.js'

const LOGIN_OUTPUT = toolOutputObject('aws_sso_login', {
  ...SSO_SESSION_OUTPUT_SHAPE,
  profile: z.string().optional()
    .describe('Profile being authenticated. Empty when the awscli default resolution applies. Returned on success and on failed / timed-out'),
})

// 成功は state と profile を必ず返す。
const LOGIN_OUTPUT_SCHEMA = standardOutputSchema(toolOutputSchema(LOGIN_OUTPUT, [['state', 'profile']]))

/**
SSO のトークンキャッシュを上書きし（destructiveHint: true）、呼ぶたびに新しい認可を始める（idempotentHint: false）。
*/
const LOGIN_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }

/**
pending 応答の案内文。autofill URL は後の chunk で届くことがあり、未確定の間は応答に無い項目を案内しない。
*/
function pendingMessage(session: Readonly<SsoLoginSession>): string {
  return (session.verificationUrlComplete === undefined
    ? 'Device authorization started. Open verificationUrl in a browser and enter userCode. '
    : 'Device authorization started. Open verificationUrlComplete in a browser; '
      + 'no code entry is needed (if you open verificationUrl, enter userCode). ')
    + 'After approval, check completion with aws_sso_login_status.'
}

async function startLogin(
  arguments_: Readonly<Record<string, unknown>>,
  registry: Readonly<LoginRegistry>,
): Promise<ExecutionResult> {
  // バージョンの判定を先に行う。`--use-device-code` は awscli 2.22 以降にしか無い。
  // 古い awscli では「不正な引数」として失敗し、そのままだと invalid-input になって対処法が伝わらない。
  const probe = await ensureAwscli()
  if (!probe.ok) {
    return {
      ok: false,
      kind: probe.kind,
      detail: probe.message,
      data: {},
    }
  }

  const session = await registry.start(profileOf(arguments_))
  const base = { state: session.state, profile: session.profile }

  switch (session.state) {
    case 'pending': {
      return {
        ok: true,
        data: { ...promptData(session), ...base },
        message: pendingMessage(session),
      }
    }
    case 'completed': {
      return {
        ok: true,
        data: { ...promptData(session), ...base },
        message: 'Already authenticated before device authorization started',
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

/**
signal は使わない。キャンセルで子を終了すると、承認を待てないため（接続断は serve.ts が片付ける）。
*/
export const tool: ToolModule = {
  name: 'aws_sso_login',
  order: 10,
  create: (options) => {
    // 既定のレジストリは、ハンドラの中でなく定義の作成時に決める。テストが渡したレジストリと共有のものが、呼び出しで混ざらないようにするため。
    const registry = options.loginRegistry ?? loginRegistry()
    return {
      name: 'aws_sso_login',
      config: {
        title: 'Start SSO login',
        description: 'Starts AWS SSO device authorization and returns the verification URL and code immediately. It does not wait for completion, so '
          + 'check with aws_sso_login_status after the user approves',
        inputSchema: z.object({ ...PROFILE_INPUT_SHAPE }),
        outputSchema: LOGIN_OUTPUT_SCHEMA,
        annotations: LOGIN_ANNOTATIONS,
      },
      handler: async (arguments_: Readonly<Record<string, unknown>>) =>
        toCallToolResult(await startLogin(arguments_, registry)),
    }
  },
}
