// review finish の結果の決め方と、レビューの停止か、指摘の一覧が無いことを知らせるコメントの本文。決まりは actions の定義書（`libs/actions/interface/authored.yaml`）の review-finish。
// GitHub を読む・書くのは libs/actions/src/commands/review-finish.ts が受け持つ。
import { isJsonObject, jsonField, tryParseJsonText } from './json.js'
import { isJsonArray } from './python-format.js'
import type { JsonValue } from './python-format.js'

export type StoppedResult = 'failed' | 'limit' | 'setup-missing'
export type JobStatus = 'success' | 'failure' | 'cancelled'

/**
execution_file の最後の `type: result` の行。claude-code-action の base-action が SDK のメッセージの配列で書く
*/
export interface ExecutionResult {
  readonly subtype: string | undefined
  readonly isError: boolean
  readonly terminalReason: string | undefined
  readonly text: string
  readonly errors: readonly string[]
}

/**
execution_file の読み方。無い（absent）、JSON の配列として読めない（unreadable）、読めた（read。result の行が無ければ last は undefined）
*/
export type ExecutionReading
  = | { readonly kind: 'absent' }
    | { readonly kind: 'unreadable' }
    | { readonly kind: 'read', readonly last: ExecutionResult | undefined }

/**
自動レビューの step の `outcome`
*/
export type ReviewOutcome = 'success' | 'failure' | 'cancelled' | 'skipped'

/**
後始末の step が渡す値。`reviewConclusion` は action の出力 `conclusion` で、Claude Code を動かさなかった run では空
*/
export interface FinishInput {
  readonly jobStatus: JobStatus
  readonly reviewOutcome: ReviewOutcome
  readonly reviewConclusion: string
  readonly hasToken: boolean
  readonly execution: ExecutionReading
}

export type NextStep = 'retry' | 'auth' | 'app-token' | 'limit'

export type SkipReason = 'job-succeeded' | 'workflow-mismatch'

export type FinishDecision
  = | { readonly action: 'skip', readonly reason: SkipReason }
    // レビューが成功で終了した。PR のコメントに指摘の一覧が無ければ、一覧が無いことを知らせるコメントを書く
    | { readonly action: 'check-findings' }
    | {
      readonly action: 'write'
      readonly result: StoppedResult
      readonly next: NextStep
      // action が書いた人の権限で止めた場合と見分けがつかないので、起動した人の権限を確かめてから書く
      readonly shouldCheckActor: boolean
    }

function stringField(object: JsonValue, key: string): string | undefined {
  const value = jsonField(object, key)
  return typeof value === 'string' ? value : undefined
}

function readResultLine(line: JsonValue): ExecutionResult {
  const errors = jsonField(line, 'errors')
  return {
    subtype: stringField(line, 'subtype'),
    isError: jsonField(line, 'is_error') === true,
    terminalReason: stringField(line, 'terminal_reason'),
    text: stringField(line, 'result') ?? '',
    errors: isJsonArray(errors) ? errors.filter(entry => typeof entry === 'string') : [],
  }
}

/**
execution_file の本文を読む。JSON の配列でなければ unreadable、result の行が無ければ last は undefined
*/
export function readExecution(text: string): ExecutionReading {
  const parsed = tryParseJsonText(text)
  if (!isJsonArray(parsed)) return { kind: 'unreadable' }
  const last = parsed.findLast(line => isJsonObject(line) && jsonField(line, 'type') === 'result')
  return { kind: 'read', last: last === undefined ? undefined : readResultLine(last) }
}

const AUTHENTICATION_ERROR = 'authentication_error'

function isAuthenticationFailure(last: Readonly<ExecutionResult>): boolean {
  return last.text.includes(AUTHENTICATION_ERROR) || last.errors.some(entry => entry.includes(AUTHENTICATION_ERROR))
}

function write(result: StoppedResult, next: NextStep, shouldCheckActor = false): FinishDecision {
  return { action: 'write', result, next, shouldCheckActor }
}

// ターンの上限を超えると、claude-code-action は成功の結果を書いた後に、conclusion を出力せずに step を失敗にする
function hasExceededMaxTurns(input: Readonly<FinishInput>, last: Readonly<ExecutionResult> | undefined): boolean {
  return input.reviewOutcome === 'failure' && input.reviewConclusion !== 'success' && last?.subtype === 'success' && !last.isError
}

function decideFailure(input: Readonly<FinishInput>): FinishDecision {
  const last = input.execution.kind === 'read' ? input.execution.last : undefined
  if (last?.isError === true && last.terminalReason === 'api_error') return write('failed', isAuthenticationFailure(last) ? 'auth' : 'retry')
  if (last?.subtype === 'error_max_turns' || hasExceededMaxTurns(input, last)) return write('limit', 'limit')
  // action は、Claude の App のトークンを受け取れずに止めたときも、空の github_token を出力する
  if (input.reviewOutcome === 'failure' && !input.hasToken) return write('setup-missing', 'app-token')
  // Claude Code が動かずに step が落ちた run には、action が書いた人の権限で止めた場合が入る
  return write('failed', 'retry', input.reviewOutcome === 'failure' && input.reviewConclusion === '')
}

/**
結果を決める。上から順に見て、最初に当たった条件で決める
*/
export function decideReviewFinish(input: Readonly<FinishInput>): FinishDecision {
  // PR のブランチでワークフローを変えた run は、Claude の App がトークンを出さず、action がレビューを飛ばして step を成功で終える
  if (input.reviewOutcome === 'success' && input.reviewConclusion === '') return { action: 'skip', reason: 'workflow-mismatch' }
  switch (input.jobStatus) {
    case 'success': { return input.reviewOutcome === 'success' ? { action: 'check-findings' } : { action: 'skip', reason: 'job-succeeded' } }
    // 時間の上限と、人が run を取り消したときは同じ cancelled で、見分けない
    case 'cancelled': { return write('limit', 'limit') }
    case 'failure': { return decideFailure(input) }
  }
}

export type StopLocation = 'before-findings' | 'after-inline' | 'unknown'

/**
停止のコメントに書く、止まった場所。after-findings は、今回の指摘の一覧を投稿した後
*/
export type StoppedLocation = StopLocation | 'after-findings'

export interface ReviewCommentReading {
  readonly body: string
  readonly createdAt: string
}

// w-pr-review の指摘のインラインコメントの先頭 `**F-NN**`
const FINDING_HEAD = /^\*\*F-\d+\*\*/u

/**
止まった場所。since より後に作られた指摘のインラインコメントがあれば after-inline。since が無ければ unknown
*/
export function stopLocationOf(comments: readonly Readonly<ReviewCommentReading>[], since: Readonly<Date> | undefined): StopLocation {
  if (since === undefined) return 'unknown'
  const sinceTime = since.getTime()
  const hasPosted = comments.some(comment => FINDING_HEAD.test(comment.body) && Date.parse(comment.createdAt) >= sinceTime)
  return hasPosted ? 'after-inline' : 'before-findings'
}

export interface RunIdentity {
  readonly runId: string
  readonly attempt: string
}

/**
同じ実行で 2 度書かないための、画面に出ない目印の行。re-run では run の ID が変わらないので、試行の番号も入れる
*/
export function stoppedMarker(run: Readonly<RunIdentity>): string {
  return `<!-- pecot-review-stopped run=${run.runId} attempt=${run.attempt} -->`
}

/**
指摘の一覧が無いことを知らせるコメントの目印の行。pecot-review.yml は stoppedMarker の目印だけを数えるので、次の push でもう一度レビューする
*/
export function notPostedMarker(run: Readonly<RunIdentity>): string {
  return `<!-- pecot-review-not-posted run=${run.runId} attempt=${run.attempt} -->`
}

export interface IssueCommentReading {
  readonly body: string
  readonly userType: string
}

/**
コメント 1 つの、本文・書き手の種類に加えて、書いた人・書いた人とリポの関係・作った時刻・更新した時刻・URL
*/
export interface IssueCommentRecord extends IssueCommentReading {
  readonly login: string
  readonly authorAssociation: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly url: string
}

/**
同じ実行の目印を持つコメントがあるか。人が目印を書き込んで記録を消せないよう、Bot のコメントだけを見る
*/
export function hasStoppedMarker(comments: readonly Readonly<IssueCommentReading>[], run: Readonly<RunIdentity>): boolean {
  return hasBotText(comments, stoppedMarker(run))
}

export function hasNotPostedMarker(comments: readonly Readonly<IssueCommentReading>[], run: Readonly<RunIdentity>): boolean {
  return hasBotText(comments, notPostedMarker(run))
}

function hasBotText(comments: readonly Readonly<IssueCommentReading>[], text: string): boolean {
  return comments.some(comment => comment.userType === 'Bot' && comment.body.includes(text))
}

// w-pr-review の指摘の一覧の見出し。pecot-review.yml の Check for an earlier review の step と同じ形で数える
const FINDINGS_HEAD = /^\s*## Findings/u

function isFindingsList(comment: Readonly<IssueCommentReading>): boolean {
  return comment.userType === 'Bot' && FINDINGS_HEAD.test(comment.body)
}

/**
since 以降に作成または更新された、bot の指摘の一覧の有無。since が無ければ、時刻を比べない
*/
export function hasPostedFindings(comments: readonly Readonly<Pick<IssueCommentRecord, 'body' | 'userType' | 'createdAt' | 'updatedAt'>>[], since: Readonly<Date> | undefined): boolean {
  const lists = comments.filter(comment => isFindingsList(comment))
  if (since === undefined) return lists.length > 0
  const sinceTime = since.getTime()
  return lists.some(({ createdAt, updatedAt }) => Date.parse(createdAt) >= sinceTime || Date.parse(updatedAt) >= sinceTime)
}

/**
次の push で、pecot-review.yml がもう一度レビューするか。レビューするのは、bot の指摘の一覧とレビューの停止のコメントのどちらも無い PR だけ
*/
export function willReviewOnPush(comments: readonly Readonly<IssueCommentReading>[]): boolean {
  return comments.every(comment => !isFindingsList(comment)) && !hasBotText(comments, '<!-- pecot-review-stopped ')
}

// テンプレートのプレースホルダ。libs/actions/src/templates/review-stopped.md の本文と同じ文字列
export const REVIEW_STOPPED_PLACEHOLDERS: Readonly<Record<'summary' | 'result' | 'location' | 'next', string>> = {
  summary: '<止まった理由を1行で>',
  result: '<結果>',
  location: '<止まった場所>',
  next: '<次にすること>',
}

const SUMMARIES: Readonly<Record<StoppedResult, string>> = {
  'failed': '自動レビューが途中で失敗して止まった',
  'limit': '自動レビューがターンか時間の上限で止まった',
  'setup-missing': '自動レビューに要る設定が足りずに止まった',
}

const RESULT_LINES: Readonly<Record<StoppedResult, string>> = {
  'failed': '`failed`（途中で失敗した）',
  'limit': '`limit`（ターンか時間の上限で止まった）',
  'setup-missing': '`setup-missing`（要る権限か設定が足りない）',
}

const LOCATION_LINES: Readonly<Record<StoppedLocation, string>> = {
  'before-findings': '指摘を投稿する前',
  'after-inline': 'インラインコメントを投稿した後（指摘の一覧はまだ無い）',
  'after-findings': '指摘の一覧を投稿した後',
  'unknown': '分からない',
}

// 利用者の値をコードの書き方の中に入れる。改行とバッククォートで書き方が崩れないよう、空白と引用符に替える
function code(text: string): string {
  return `\`${text.replaceAll(/\s+/gu, ' ').replaceAll('`', '\'')}\``
}

function nextLine(next: NextStep, triggerPhrase: string): string {
  const retry = `PR に ${code(triggerPhrase)} とコメントして起動し直す`
  switch (next) {
    case 'retry': { return `実行の記録で原因を確かめてから、${retry}` }
    case 'auth': { return `モデルの認証に失敗した。${code('claude setup-token')} でトークンを作り直し、secret ${code('CLAUDE_CODE_OAUTH_TOKEN')} に登録し直す。その後、${retry}` }
    case 'app-token': { return `リポに Claude の GitHub App を入れてから、${retry}` }
    case 'limit': { return `変数 ${code('PECOT_REVIEW_MAX_TURNS')}・${code('PECOT_REVIEW_TIMEOUT_MINUTES')} で上限を上げる。その後、PR に ${code(triggerPhrase)} とコメントして起動し直す` }
  }
}

export interface ReviewStoppedValues {
  readonly result: StoppedResult
  readonly next: NextStep
  readonly location: StoppedLocation
  readonly triggerPhrase: string
  readonly run?: RunIdentity
}

/**
テンプレートの本文（フロントマターと冒頭のコメントを外したもの）のプレースホルダを埋める。
run があれば、末尾に目印の行を足す
*/
export function renderReviewStopped(templateBody: string, values: Readonly<ReviewStoppedValues>): string {
  const filled = templateBody
    .replace(REVIEW_STOPPED_PLACEHOLDERS.summary, () => SUMMARIES[values.result])
    .replace(REVIEW_STOPPED_PLACEHOLDERS.result, () => RESULT_LINES[values.result])
    .replace(REVIEW_STOPPED_PLACEHOLDERS.location, () => LOCATION_LINES[values.location])
    .replace(REVIEW_STOPPED_PLACEHOLDERS.next, () => nextLine(values.next, values.triggerPhrase))
    .trim()
  return values.run === undefined ? `${filled}\n` : `${filled}\n\n${stoppedMarker(values.run)}\n`
}

// テンプレートのプレースホルダ。libs/actions/src/templates/review-not-posted.md の本文と同じ文字列
export const REVIEW_NOT_POSTED_PLACEHOLDERS: Readonly<Record<'findings' | 'next', string>> = {
  findings: '<指摘の投稿先>',
  next: '<次にすること>',
}

const FINDINGS_LINES: Readonly<Record<StopLocation, string>> = {
  'before-findings': '指摘は投稿されていない',
  'after-inline': '行へのコメントだけに投稿されている',
  'unknown': '分からない',
}

export interface ReviewNotPostedValues {
  readonly location: StopLocation
  readonly isReviewedOnPush: boolean
  readonly triggerPhrase: string
  readonly run?: RunIdentity
}

/**
renderReviewStopped と同じ方法で、指摘の一覧が無いことを知らせるコメントの本文を作る
*/
export function renderReviewNotPosted(templateBody: string, values: Readonly<ReviewNotPostedValues>): string {
  const push = values.isReviewedOnPush ? 'PR のブランチに commit を push するか、' : ''
  const filled = templateBody
    .replace(REVIEW_NOT_POSTED_PLACEHOLDERS.findings, () => FINDINGS_LINES[values.location])
    .replace(REVIEW_NOT_POSTED_PLACEHOLDERS.next, () => `${push}PR に ${code(values.triggerPhrase)} とコメントして、もう一度レビューする`)
    .trim()
  return values.run === undefined ? `${filled}\n` : `${filled}\n\n${notPostedMarker(values.run)}\n`
}
