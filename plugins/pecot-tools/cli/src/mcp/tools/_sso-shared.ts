// aws_sso_login と aws_sso_login_status が使う出力の形と、失敗の結果の作成。
// SSO の 2 件は許可リストのエントリを持たない。実 awscli のテストが許可リストの全件を呼び出し、本物のデバイス認証を発行するため。

import { z } from 'zod'

import type { FailureKind } from '../../domain/allowlist.js'
import type { SsoLoginSession } from '../../infra/sso/login-registry.js'
import { limitOutput, type ExecutionResult } from '../result.js'

/**
promptData が返す項目と state。2 件が共通に返す。
*/
export const SSO_SESSION_OUTPUT_SHAPE = {
  state: z.enum(['pending', 'completed', 'failed', 'timed-out']).optional()
    .describe('State of the device authorization. Returned on success and on failed / timed-out'),
  verificationUrl: z.string().optional()
    .describe('URL to open in a browser to approve (success only, once awscli has printed it)'),
  verificationUrlComplete: z.string().optional()
    .describe('URL with the code filled in; no code entry is needed (success only, once awscli has printed it)'),
  userCode: z.string().optional()
    .describe('Code to enter at verificationUrl (success only, once awscli has printed it)'),
}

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
export const OUTPUT_TRUNCATION_NOTE = '(Output exceeded the limit, so only the beginning is included)'

export function profileOf(arguments_: Readonly<Record<string, unknown>>): string | undefined {
  const profile = arguments_['profile']
  return typeof profile === 'string' ? profile : undefined
}

/**
応答の項目に載せる URL / コード。確定前と、デバイスフローに入らなかった場合は載らない。
*/
export function promptData(session: Readonly<SsoLoginSession>): Record<string, unknown> {
  return {
    ...(session.verificationUrl !== undefined && { verificationUrl: session.verificationUrl }),
    ...(session.verificationUrlComplete !== undefined && { verificationUrlComplete: session.verificationUrlComplete }),
    ...(session.userCode !== undefined && { userCode: session.userCode }),
  }
}

function hintOf(kind: FailureKind): string {
  // eslint-disable-next-line security/detect-object-injection -- kind は FailureKind の列挙値
  return SSO_FAILURE_HINTS[kind]
}

/**
失敗セッションを ExecutionResult にする。
*/
export function failureResult(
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
export function timedOutResult(data: Readonly<Record<string, unknown>>): ExecutionResult {
  return {
    ok: false,
    kind: 'timeout',
    detail: `SSO authentication timed out. ${hintOf('timeout')}`,
    data: { ...data },
  }
}
