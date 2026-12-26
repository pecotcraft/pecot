// 全ツール共通の入出力スキーマと、許可リストのエントリを 1 本の実行手順へ通す処理。
// 秘匿化と上限の掛け忘れを防ぐため、検証から切り詰めまでの手順はここに 1 本だけ置く。

/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- call.signal は mutable */

import { z } from 'zod'

import type { StandardSchemaWithJSON, ToolAnnotations } from '@modelcontextprotocol/server'

import {
  PROFILE_PATTERN,
  REGION_PATTERN,
  type AllowlistEntry,
  type FailureKind,
} from '../../domain/allowlist.js'
import { buildArguments, validateInput, type CommonOptions } from '../../domain/arguments.js'
import { classifyFailure } from '../../domain/failure.js'
import { redactEnvironmentValues, redactSecrets } from '../../domain/redact.js'
import { ensureAwscli, OUTPUT_LIMIT_BYTES, runAwscli, type SpawnResult } from '../../infra/awscli.js'
import type { LoginRegistry } from '../../infra/sso/login-registry.js'
import { standardOutputSchema, toolOutputSchema, type SuccessRequired } from '../output-schema.js'
import { limitOutput, toCallToolResult, type ExecutionResult } from '../result.js'
import type { ToolCallContext, ToolDefinition } from '../server.js'

/**
1 回の awscli 呼び出しに与える既定の制限時間。
*/
export const TOOL_TIMEOUT_MS = 120_000

/**
`profile` だけの入力。SSO の 2 件は region を取らないので、共通入力から切り出す。
*/
export const PROFILE_INPUT_SHAPE = {
  profile: z.string().regex(PROFILE_PATTERN).optional()
    .describe('AWS profile name. If omitted, the awscli default resolution applies'),
}

/**
全ツール共通の任意入力。書式は allowlist.ts の PROFILE_PATTERN / REGION_PATTERN を載せ、tools/list で書式を見せる。
*/
export const COMMON_INPUT_SHAPE = {
  ...PROFILE_INPUT_SHAPE,
  region: z.string().regex(REGION_PATTERN).optional()
    .describe('AWS region (e.g. ap-northeast-1). If omitted, the awscli default resolution applies'),
}

/**
クライアント側ページング（`--max-items` / `--starting-token`）を持つツールの入力。
*/
export const MAX_ITEMS_PAGINATION_SHAPE = {
  max_items: z.number().int().min(1).optional().describe('Maximum number of items in one response'),
  starting_token: z.string().optional().describe('nextToken from the previous response. Fetches the next page'),
}

/**
API 固有ページング（`logs get-log-events`）を持つツールの入力。
*/
export const LIMIT_NEXT_TOKEN_PAGINATION_SHAPE = {
  limit: z.number().int().min(1).max(10_000).optional().describe('Maximum number of events to return (1-10000)'),
  next_token: z.string().optional().describe('nextForwardToken / nextBackwardToken from the previous response. With nextForwardToken, set start_from_head to true'),
  start_from_head: z.boolean().default(false).describe('If true, returns the oldest events first. Must be true when next_token is a nextForwardToken'),
}

/**
全ツールの outputSchema に並べる共通の 4 項目。
*/
export const COMMON_OUTPUT_SHAPE = {
  kind: z.string().optional().describe('Failure kind (failure only): not-allowed / invalid-input = rejected before running, timeout, awscli-missing, and the awscli failure kinds'),
  detail: z.string().optional().describe('Full text of the failure and how to recover (failure only)'),
  log: z.string().optional().describe('Redacted awscli output, only the beginning when it exceeds the limit (failure only)'),
  warnings: z.array(z.string()).optional()
    .describe('Warnings raised during the run, such as top-level keys of the awscli JSON output that the tool does not declare and dropped (omitted when there are none)'),
}

/**
awscli の出力から pecot-tools が作る項目。JSON のツールも、出力を JSON の object として読めないと lines を返す。
*/
const AWSCLI_OUTPUT_SHAPE = {
  lines: z.array(z.string()).optional()
    .describe('Output split into lines (success only). Returned when the output is not a JSON object: commands without JSON output, empty output, or warnings only'),
  output: z.string().optional()
    .describe('Beginning of the redacted output when it exceeds the limit (success only, together with truncated)'),
  truncated: z.boolean().optional()
    .describe('true when the output exceeded the limit and output holds only its beginning (success only)'),
}

const NEXT_TOKEN_OUTPUT_SHAPE = {
  NextToken: z.string().optional()
    .describe('Pagination token that awscli adds when max_items cut the result (success only). Same value as nextToken'),
  nextToken: z.string().optional()
    .describe('Pass as starting_token to fetch the next page (success only). Present only when max_items cut the result'),
}

/**
AWS の応答の最上位のキーごとの型。入れ子の中は AWS が決める形なので開いたまま宣言する。
*/
export type ResponseShape = Readonly<Record<string, z.ZodType>>

/**
AWS の日時。awscli の出力は ISO 8601 の文字列だが、`cli_timestamp_format = none` の設定があると epoch 秒の数になる。
*/
export function awsTimestamp(description: string): z.ZodType {
  return z.union([z.string(), z.number()]).describe(description)
}

/**
AWS が中身を決める object 1 つ。
*/
export function awsObject(description: string): z.ZodType {
  return z.looseObject({}).describe(description)
}

/**
AWS が中身を決める object の配列。
*/
export function awsObjects(description: string): z.ZodType {
  return z.array(z.looseObject({})).describe(description)
}

/**
落としたキーを知らせる warnings の 1 行。
*/
function droppedKeysWarning(keys: readonly string[]): string {
  return `Dropped undeclared top-level keys: ${keys.join(', ')}`
}

/**
失敗種別ごとの再試行方法。detail の後半に載せる。
*/
const FAILURE_HINTS: Record<FailureKind, string> = {
  'not-allowed': 'Operation not allowed. Use only the exposed tools',
  'invalid-input': 'Fix the input and run again',
  'awscli-missing': 'Install awscli v2 (2.22 or later) and add it to PATH',
  'auth-missing': 'Not authenticated. Run aws_sso_login or specify a profile',
  'auth-expired': 'Authentication has expired. Run aws_sso_login to sign in again',
  'auth-invalid': 'AWS rejected the credentials. Check the access key, the profile and the region. Run aws_sso_login only for an SSO profile',
  'permission-denied': 'Permission denied. Check the profile / role',
  'resource-not-found': 'Resource not found. Check the name and region',
  'region-missing': 'No region is set. Specify region, or set a region in the profile',
  'throttled': 'AWS is throttling requests. Wait a while and run again',
  'connection-failed': 'Could not connect to AWS. Check the network, the proxy and the region. '
    + 'For a certificate error, set the CA certificate with AWS_CA_BUNDLE',
  'query-not-finished': 'The query has not finished. Check its state with aws_athena_get_query_execution, '
    + 'and get the results after it succeeds',
  'timeout': 'Timed out. Narrow the range and run again. If it times out again, check the network connection to AWS',
  'other': 'awscli failed. Check log',
}

/**
max_items のあるツールで、出力の量を制限する方法の案内。
*/
const MAX_ITEMS_ADVICE = 'Reduce max_items or split the request with starting_token.'

/**
出力が上限を超えたときの案内。
*/
function truncationMessage(entry: Readonly<AllowlistEntry>): string {
  return `Output exceeded the limit of ${String(OUTPUT_LIMIT_BYTES)} bytes, so only the beginning is returned. `
    + (entry.truncationAdvice?.message ?? MAX_ITEMS_ADVICE)
}

/**
log が上限で切り詰められたときに detail へ足す注記。
*/
const LOG_TRUNCATION_NOTE = '(log exceeded the limit, so only the beginning is included)'

/**
実行前に拒否したときの理由。awscli は起動しない。
*/
export interface PreExecutionRejection {
  readonly kind: 'not-allowed' | 'invalid-input'
  readonly message: string
}

export interface ExecuteOptions {
  /**
  既定は TOOL_TIMEOUT_MS。
  */
  readonly timeoutMs?: number
  /**
  静的宣言で表せない拒否条件。awscli 未導入で拒否が awscli-missing に化けないよう、存在確認より前に評価する。
  */
  readonly reject?: (arguments_: Readonly<Record<string, unknown>>) => PreExecutionRejection | undefined
  /**
  JSON 出力のうち残す最上位のキー。無ければ絞らない。
  */
  readonly responseKeys?: ReadonlySet<string>
}

/**
ツール定義を組み立てるときの調整点。テストが timeoutMs を短縮する。
*/
export interface ToolOptions {
  readonly timeoutMs?: number
  /**
  SSO の 2 件が使うログインレジストリ。既定はプロセス共有のインスタンス。
  */
  readonly loginRegistry?: LoginRegistry
}

/**
allowlistedTool へ渡すツール 1 件の宣言。
*/
export interface AllowlistedToolSpec {
  readonly entry: AllowlistEntry
  readonly title: string
  readonly description: string
  readonly inputSchema: z.ZodObject
  readonly reject?: ExecuteOptions['reject']
  /**
  AWS の応答の最上位のキー（API リファレンスの Response Syntax）。awscli の JSON を出すツールだけが持つ。
  awscli のページングが足す NextToken は allowlistedTool が足すので、ここには書かない。
  */
  readonly responseShape?: ResponseShape
  /**
  AWS の応答で必ず返る最上位のキー。根拠は awscli 同梱の botocore のモデルの出力の shape の required。
  */
  readonly responseRequired?: readonly string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value instanceof Object && !Array.isArray(value)
}

function commonOptions(arguments_: Readonly<Record<string, unknown>>): CommonOptions {
  const profile = arguments_['profile']
  const region = arguments_['region']
  return {
    ...((typeof profile === 'string') && { profile }),
    ...((typeof region === 'string') && { region }),
  }
}

function parseJsonOutput(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    return isRecord(parsed) ? parsed : undefined
  }
  catch {
    // JSON として読めない出力（空・警告のみ等）は行配列へ落とす。
    return undefined
  }
}

function toLines(text: string): string[] {
  const body = text.endsWith('\n') ? text.slice(0, -1) : text
  return body === '' ? [] : body.split('\n')
}

function failureMessage(toolName: string, kind: FailureKind): string {
  // eslint-disable-next-line security/detect-object-injection -- kind は FailureKind の列挙値
  return `${toolName} failed (${kind}). ${FAILURE_HINTS[kind]}`
}

/**
宣言したキーだけを残す。outputSchema は閉じているので、宣言に無いキーを返すと SDK が呼び出しごと止めるため。
*/
function keepDeclaredKeys(
  parsed: Readonly<Record<string, unknown>>,
  responseKeys: ReadonlySet<string> | undefined,
): Record<string, unknown> {
  if (responseKeys === undefined) return { ...parsed }

  const dropped = Object.keys(parsed).filter(key => !responseKeys.has(key))
  const kept = Object.fromEntries(Object.entries(parsed).filter(([key]) => responseKeys.has(key)))
  return dropped.length === 0 ? kept : { ...kept, warnings: [droppedKeysWarning(dropped)] }
}

/**
成功時の data。JSON 出力は宣言したキーを、非 JSON 出力は行配列にする。
*/
function successData(
  entry: Readonly<AllowlistEntry>,
  stdout: string,
  responseKeys: ReadonlySet<string> | undefined,
): Record<string, unknown> {
  const parsed = entry.jsonOutput ? parseJsonOutput(stdout) : undefined
  if (parsed === undefined) return { lines: toLines(stdout) }

  const data = keepDeclaredKeys(parsed, responseKeys)
  const nextToken = parsed['NextToken']
  return typeof nextToken === 'string' && entry.pagination === 'max-items' ? { ...data, nextToken } : data
}

/**
一致するものが無いことを示す終了か。同じ終了コードの失敗と区別するため、標準出力と標準エラー出力が空であることも確かめる。
*/
function isEmptyResult(entry: Readonly<AllowlistEntry>, result: Readonly<SpawnResult>): boolean {
  return entry.emptyResultExitCode !== undefined
    && result.exitCode === entry.emptyResultExitCode
    && result.stdout === ''
    && result.stderr === ''
}

/**
許可リストのエントリ 1 件を実行し、ExecutionResult を返す。検証で弾けば awscli を起動せず、出力は秘匿化と上限を通す。
*/
export async function executeAllowlisted(
  entry: Readonly<AllowlistEntry>,
  arguments_: Readonly<Record<string, unknown>>,
  call: ToolCallContext,
  options: Readonly<ExecuteOptions> = {},
): Promise<ExecutionResult> {
  const invalid = validateInput(entry, arguments_)
  if (invalid !== undefined) {
    return {
      ok: false,
      kind: invalid.kind,
      detail: invalid.message,
      data: {},
    }
  }

  const rejected = options.reject?.(arguments_)
  if (rejected !== undefined) {
    return {
      ok: false,
      kind: rejected.kind,
      detail: rejected.message,
      data: {},
    }
  }

  const probe = await ensureAwscli()
  if (!probe.ok) {
    return {
      ok: false,
      kind: probe.kind,
      detail: probe.message,
      data: {},
    }
  }

  const result = await runAwscli(buildArguments(entry, arguments_, commonOptions(arguments_)), {
    timeoutMs: options.timeoutMs ?? TOOL_TIMEOUT_MS,
    signal: call.signal,
  })

  if (result.timedOut || (result.exitCode !== 0 && !isEmptyResult(entry, result))) {
    const kind = classifyFailure({
      exitCode: result.exitCode,
      stderr: result.stderr,
      timedOut: result.timedOut,
      ...(result.spawnErrorCode !== undefined && { spawnErrorCode: result.spawnErrorCode }),
    })
    // 巨大な出力は先頭だけを log に載せる。通知せず欠けると読み手が全文だと誤認するため、
    // 切り詰めたことを detail に残す。
    const limitedStderr = limitOutput(redactSecrets(result.stderr))
    return {
      ok: false,
      kind,
      detail: failureMessage(entry.toolName, kind)
        + (limitedStderr.truncated ? LOG_TRUNCATION_NOTE : ''),
      data: limitedStderr.text === '' ? {} : { log: limitedStderr.text },
    }
  }

  // redactSecrets は JSON の `\"` の `\` まで置き換えるので、先に実行すると環境変数の値の後ろの部分が残る。
  const stdout = entry.redactsEnvironmentValues === true ? redactEnvironmentValues(result.stdout) : result.stdout
  const limited = limitOutput(redactSecrets(stdout))
  if (limited.truncated) {
    return {
      ok: true,
      data: { output: limited.text, truncated: true },
      message: truncationMessage(entry),
    }
  }

  return {
    ok: true,
    data: successData(entry, limited.text, options.responseKeys),
    message: `${entry.toolName} succeeded`,
  }
}

/**
annotations を許可リストの kind から導く。destructiveHint・idempotentHint は readOnlyHint が false のときだけ意味を持つので、read には出さない。
execute は新しい結果を書くだけで、書くたびに別の結果になる。
*/
function annotationsOf(entry: Readonly<AllowlistEntry>): ToolAnnotations {
  return entry.kind === 'read'
    ? { readOnlyHint: true, openWorldHint: true }
    : { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
}

/**
AWS の応答のキーのうち、残す最上位のキー。max-items のツールは awscli が足す NextToken も残す。
*/
function responseShapeOf(spec: Readonly<AllowlistedToolSpec>): Record<string, z.ZodType> {
  if (spec.entry.jsonOutput !== (spec.responseShape !== undefined)) {
    throw new TypeError(`${spec.entry.toolName}: responseShape is required exactly when the command has JSON output`)
  }
  const undeclared = (spec.responseRequired ?? []).filter(key => !Object.hasOwn(spec.responseShape ?? {}, key))
  if (undeclared.length > 0) {
    throw new TypeError(`${spec.entry.toolName}: responseRequired has keys not in responseShape: ${undeclared.join(', ')}`)
  }
  const optional = Object.fromEntries(Object.entries(spec.responseShape ?? {}).map(([key, type]) => [key, type.optional()]))
  return spec.entry.pagination === 'max-items' ? { ...optional, NextToken: NEXT_TOKEN_OUTPUT_SHAPE.NextToken } : optional
}

/**
成功の形ごとの必須項目。JSON のツールは、AWS の応答で必ず返るキーを言えるときだけ枝を置く（言えなければ `{}` の成功もありうる）。
*/
function successRequiredOf(spec: Readonly<AllowlistedToolSpec>): SuccessRequired {
  const awscliOutput = [['lines'], ['output', 'truncated']]
  if (!spec.entry.jsonOutput) return awscliOutput
  const required = spec.responseRequired ?? []
  return required.length > 0 ? [required, ...awscliOutput] : []
}

/**
ツール 1 件の outputSchema。AWS の応答のキー・pecot-tools が足す項目・共通の 4 項目を、閉じた object に並べる。
*/
function outputSchemaOf(spec: Readonly<AllowlistedToolSpec>, responseShape: Readonly<Record<string, z.ZodType>>): StandardSchemaWithJSON {
  const output = toolOutputObject(spec.entry.toolName, responseShape, {
    ...AWSCLI_OUTPUT_SHAPE,
    ...(spec.entry.pagination === 'max-items' && { nextToken: NEXT_TOKEN_OUTPUT_SHAPE.nextToken }),
  })
  return standardOutputSchema(toolOutputSchema(output, successRequiredOf(spec)))
}

/**
ツールの項目・pecot-tools が足す項目・共通の 4 項目を、閉じた object に並べる。名前が重なると、後の項目が知らせなしに上書きするので止める
*/
export function toolOutputObject(
  toolName: string,
  shape: Readonly<z.ZodRawShape>,
  added: Readonly<z.ZodRawShape> = {},
): z.ZodObject {
  const reserved = [...Object.keys(shape), ...Object.keys(added)].filter(key => Object.hasOwn(COMMON_OUTPUT_SHAPE, key))
  if (reserved.length > 0) throw new TypeError(`${toolName}: output keys reserved for the common fields of the MCP result: ${reserved.join(', ')}`)
  const overlapped = Object.keys(shape).filter(key => Object.hasOwn(added, key))
  if (overlapped.length > 0) throw new TypeError(`${toolName}: output keys that overlap the fields pecot-tools adds: ${overlapped.join(', ')}`)
  return z.strictObject({ ...shape, ...added, ...COMMON_OUTPUT_SHAPE })
}

/**
許可リストのエントリ 1 件を MCP ツール定義にする。zod の検証は SDK が済ませるので、ハンドラで再 parse しない。
*/
export function allowlistedTool(
  spec: Readonly<AllowlistedToolSpec>,
  options: Readonly<ToolOptions> = {},
): ToolDefinition {
  const responseShape = responseShapeOf(spec)
  const executeOptions: ExecuteOptions = {
    ...(options.timeoutMs !== undefined && { timeoutMs: options.timeoutMs }),
    ...(spec.reject !== undefined && { reject: spec.reject }),
    ...(spec.entry.jsonOutput && { responseKeys: new Set(Object.keys(responseShape)) }),
  }

  return {
    name: spec.entry.toolName,
    config: {
      title: spec.title,
      description: spec.description,
      inputSchema: spec.inputSchema,
      outputSchema: outputSchemaOf(spec, responseShape),
      annotations: annotationsOf(spec.entry),
    },
    handler: async (arguments_: Readonly<Record<string, unknown>>, call: ToolCallContext) =>
      toCallToolResult(await executeAllowlisted(spec.entry, arguments_, call, executeOptions)),
  }
}
