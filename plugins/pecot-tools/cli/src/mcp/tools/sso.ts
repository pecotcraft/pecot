// SSO 認証の 2 段構成。開始と完了確認を別ツールに分け、子の保持は login-registry.ts が持つ。
// 許可リストに入れない。実 awscli テストが全件を通すため、入れると実行のたびに本物のデバイス認証が発行される。

import { z } from 'zod'

import type { FailureKind } from '../../domain/allowlist.js'
import { ensureAwscli } from '../../infra/awscli.js'
import {
  loginRegistry as sharedLoginRegistry,
  type LoginRegistry,
  type SsoLoginSession,
} from '../../infra/sso/login-registry.js'
import { standardOutputSchema, toolOutputSchema } from '../output-schema.js'
import { limitOutput, toCallToolResult, type ExecutionResult } from '../result.js'
import type { ToolDefinition } from '../server.js'
import {
  PROFILE_INPUT_SHAPE,
  toolOutputObject,
  type ToolOptions,
} from './_shared.js'

/**
promptData が返す項目と state。2 件が共通に返す。
*/
const SSO_SESSION_OUTPUT_SHAPE = {
  state: z.enum(['pending', 'completed', 'failed', 'timed-out']).optional()
    .describe('State of the device authorization. Returned on success and on failed / timed-out'),
  verificationUrl: z.string().optional()
    .describe('URL to open in a browser to approve (success only, once awscli has printed it)'),
  verificationUrlComplete: z.string().optional()
    .describe('URL with the code filled in; no code entry is needed (success only, once awscli has printed it)'),
  userCode: z.string().optional()
    .describe('Code to enter at verificationUrl (success only, once awscli has printed it)'),
}

const LOGIN_OUTPUT = toolOutputObject('aws_sso_login', {
  ...SSO_SESSION_OUTPUT_SHAPE,
  profile: z.string().optional()
    .describe('Profile being authenticated. Empty when the awscli default resolution applies. Returned on success and on failed / timed-out'),
})

const STATUS_OUTPUT = toolOutputObject('aws_sso_login_status', {
  ...SSO_SESSION_OUTPUT_SHAPE,
  output: z.string().optional()
    .describe('awscli output when the state is completed, only the beginning when it exceeds the limit'),
})

// 成功は、開始なら state と profile、状態確認なら state を必ず返す。
const LOGIN_OUTPUT_SCHEMA = standardOutputSchema(toolOutputSchema(LOGIN_OUTPUT, [['state', 'profile']]))
const STATUS_OUTPUT_SCHEMA = standardOutputSchema(toolOutputSchema(STATUS_OUTPUT, [['state']]))

/**
SSO 専用の失敗種別ごとの再試行方法。共通表は「aws_sso_login を実行」と案内するので、SSO 自身の失敗に使うと循環する。
*/
const SSO_FAILURE_HINTS: Record<FailureKind, string> = {
  'not-allowed': 'Operation not allowed. Use only the exposed tools',
  'invalid-input': 'Fix the profile and run again',
  'awscli-missing': 'Install awscli v2 (2.22 or later) and add it to PATH',
  'auth-missing': 'The profile has no SSO configuration. Run aws configure sso in a terminal',
  'auth-expired': 'Could not read the token cache. Check the SSO settings of the profile',
  'auth-invalid': 'AWS rejected the access key of the profile. Check the access key, or use an SSO profile',
  'permission-denied': 'Check that the SSO permission set includes the target account',
  'resource-not-found': 'Check sso_start_url / sso_region of the profile',
  'region-missing': 'No region is set. Set sso_region of the profile',
  'throttled': 'AWS is throttling requests. Wait a while and call aws_sso_login again',
  'connection-failed': 'Could not connect to AWS. Check the network, the proxy and sso_region of the profile. '
    + 'For a certificate error, set the CA certificate with AWS_CA_BUNDLE',
  // sso login はクエリを実行しないので、この種別にならない
  'query-not-finished': 'awscli failed. Check log',
  'timeout': 'Authentication did not complete within the time limit. '
    + 'Call aws_sso_login again and approve the login at the returned URL. '
    + 'If no URL was returned, check the network, the proxy and sso_region of the profile first',
  'other': 'awscli failed. Check log',
}

/**
出力が上限で切り詰められたときに文へ足す注記。
*/
const OUTPUT_TRUNCATION_NOTE = '(Output exceeded the limit, so only the beginning is included)'

/**
login は SSO のトークンキャッシュを上書きし（destructiveHint: true）、呼ぶたびに新しい認可を始める（idempotentHint: false）。
status の結果は外界の承認の進み具合で変わるので、openWorldHint は 2 件とも true。
*/
const LOGIN_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }
const STATUS_ANNOTATIONS = { readOnlyHint: true, openWorldHint: true }

function profileOf(arguments_: Readonly<Record<string, unknown>>): string | undefined {
  const profile = arguments_['profile']
  return typeof profile === 'string' ? profile : undefined
}

/**
応答の項目に載せる URL / コード。確定前と、デバイスフローに入らなかった場合は載らない。
*/
function promptData(session: Readonly<SsoLoginSession>): Record<string, unknown> {
  return {
    ...(session.verificationUrl !== undefined && { verificationUrl: session.verificationUrl }),
    ...(session.verificationUrlComplete !== undefined && { verificationUrlComplete: session.verificationUrlComplete }),
    ...(session.userCode !== undefined && { userCode: session.userCode }),
  }
}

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

function hintOf(kind: FailureKind): string {
  // eslint-disable-next-line security/detect-object-injection -- kind は FailureKind の列挙値
  return SSO_FAILURE_HINTS[kind]
}

/**
失敗セッションを ExecutionResult にする。
*/
function failureResult(
  session: Readonly<SsoLoginSession>,
  data: Readonly<Record<string, unknown>>,
): ExecutionResult {
  /* c8 ignore next -- レジストリは failed に必ず kind を付ける。既定値は型を閉じるための防御網 */
  const kind = session.kind ?? 'other'
  const limited = limitOutput(session.output)

  return {
    ok: false,
    kind,
    detail: `SSO authentication failed (${kind}). ${hintOf(kind)}`
      + (limited.truncated ? OUTPUT_TRUNCATION_NOTE : ''),
    data: limited.text === '' ? { ...data } : { ...data, log: limited.text },
  }
}

/**
時間切れセッションを ExecutionResult にする。
*/
function timedOutResult(data: Readonly<Record<string, unknown>>): ExecutionResult {
  return {
    ok: false,
    kind: 'timeout',
    detail: `SSO authentication timed out. ${hintOf('timeout')}`,
    data: { ...data },
  }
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

/**
SSO の 2 件を組み立てる。signal を使わないのは、キャンセルで子を落とすと 2 段構成の趣旨に反するため（接続断は serve.ts が片付ける）。
*/
export function ssoTools(options: Readonly<ToolOptions> = {}): readonly ToolDefinition[] {
  // 既定の解決はここで済ませる。ハンドラ内で遅延解決すると、テストが注入したレジストリと
  // 共有インスタンスのどちらを見るかが呼び出し時まで決まらない。
  const registry = options.loginRegistry ?? sharedLoginRegistry()

  return [
    {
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
    },
    {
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
    },
  ]
}
