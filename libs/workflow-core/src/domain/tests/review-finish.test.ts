/**
@module-tag component
*/
// review finish の結果の決め方と、止まったことを知らせるコメントの本文を確かめる。
// 表は actions の定義書（`packages/pecot-actions/interface/authored.yaml`）の review-finish。

import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { stripFrontmatter, stripLeadingHtmlComment } from '../frontmatter.js'
import { decideReviewFinish, hasNotPostedMarker, hasPostedFindings, hasStoppedMarker, notPostedMarker, readExecution, renderReviewNotPosted, renderReviewStopped, REVIEW_NOT_POSTED_PLACEHOLDERS, REVIEW_STOPPED_PLACEHOLDERS, stopLocationOf, stoppedMarker, willReviewOnPush } from '../review-finish.js'
import type { ExecutionReading, FinishInput, JobStatus, NextStep, ReviewNotPostedValues, ReviewOutcome, ReviewStoppedValues, StopLocation, StoppedResult } from '../review-finish.js'

testFeature('PA-ACTION-REVIEW_FINISH')

// packages/pecot-actions/src/templates/review-stopped.md を写す。実物がプレースホルダを持つことは、actions の review-stopped-template.test.ts が確かめる
const TEMPLATE = '---\ntemplate: review-stopped\n---\n\n## Review stopped — 自動レビューが停止しました\n\n- 原因: <原因>\n- 指摘の一覧: <指摘の一覧>\n- 対処方法: <対処方法>\n'
const TEMPLATE_BODY = stripLeadingHtmlComment(stripFrontmatter(TEMPLATE))

function resultLine(fields: Readonly<Record<string, unknown>>): string {
  return JSON.stringify([{ type: 'system', subtype: 'init' }, { type: 'assistant' }, { type: 'result', ...fields }])
}

const ABSENT: ExecutionReading = { kind: 'absent' }

interface FinishInputValues {
  readonly job?: JobStatus
  readonly outcome?: ReviewOutcome
  readonly conclusion?: string
  readonly hasToken?: boolean
  readonly execution?: ExecutionReading
}

// 既定は、Claude Code が動いて失敗した run（job と step が failure、conclusion が failure、トークンあり）
function finishInput(values: Readonly<FinishInputValues> = {}): FinishInput {
  return {
    jobStatus: values.job ?? 'failure',
    reviewOutcome: values.outcome ?? 'failure',
    reviewConclusion: values.conclusion ?? 'failure',
    hasToken: values.hasToken ?? true,
    execution: values.execution ?? ABSENT,
  }
}

function executionOf(fields: Readonly<Record<string, unknown>>): ExecutionReading {
  return readExecution(resultLine(fields))
}

const MAX_TURNS = executionOf({ subtype: 'error_max_turns', is_error: true, terminal_reason: 'max_turns' })
// 上限を超えても、claude-code-action は成功の結果を書いてから step を失敗にする
const OVER_MAX_TURNS = executionOf({ subtype: 'success', is_error: false, num_turns: 69 })
const AUTH_FAILURE = executionOf({ subtype: 'success', is_error: true, terminal_reason: 'api_error', result: 'API Error: Token exchange failed with status 401: {"error":{"type":"authentication_error"}}' })
const SUCCESS_WITH_API_ERROR = executionOf({ subtype: 'success', is_error: true, terminal_reason: 'api_error', result: 'error 4012 tokens' })

describe('readExecution', () => {
  it('最後の result の行から、subtype・is_error・terminal_reason・result・errors を読み取る', async () => {
    await explains('Claude Code の実行結果を読み取る `readExecution` のテストです。JSON の配列に result の行が複数ある場合に、最後の行の `subtype` や `is_error` などを読み取り、文字列でない `errors` の要素は除くことを確認します。')
    const text = givenStepSync('result の行が複数ある実行結果の JSON がある', () => JSON.stringify([
      { type: 'result', subtype: 'success', is_error: false, result: 'first' },
      { type: 'assistant' },
      { type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'tool_error', errors: ['boom', 1] },
    ]))
    const reading = whenStepSync('実行結果を読み取る', () => readExecution(text))
    thenStepSync('最後の result の行の内容を返し、文字列でない errors の要素は除く', () => {
      expect(reading).toEqual({ kind: 'read', last: { subtype: 'error_during_execution', isError: true, terminalReason: 'tool_error', text: '', errors: ['boom'] } })
    })
  })

  it('result の行が存在しなければ、last を undefined にする', async () => {
    await explains('result の行が存在しない場合の、`readExecution` のテストです。`type` が `result` の行がないとき、`last` が `undefined` の `read` を返すことを確認します。')
    const text = givenStepSync('result の行が無い実行結果の JSON がある', () => JSON.stringify([{ type: 'assistant' }]))
    const reading = whenStepSync('実行結果を読み取る', () => readExecution(text))
    thenStepSync('last を持たない read を返す', () => {
      expect(reading).toEqual({ kind: 'read', last: undefined })
    })
  })

  it.each(['not json', '{"type":"result"}'])('JSON の配列でない本文（%s）は、unreadable として扱う', async (text) => {
    await explains('JSON の配列として読めない場合の、`readExecution` のテストです。JSON ではない文字列や、配列ではない JSON を渡したとき、`unreadable` を返すことを確認します。')
    const body = givenStepSync(`JSON の配列でない本文 ${text} がある`, () => text)
    const reading = whenStepSync('実行結果を読み取る', () => readExecution(body))
    thenStepSync('unreadable を返す', () => {
      expect(reading).toEqual({ kind: 'unreadable' })
    })
  })
})

describe('decideReviewFinish', () => {
  it.each<[string, FinishInput, StoppedResult, NextStep, boolean]>([
    ['job が cancelled', finishInput({ job: 'cancelled', outcome: 'cancelled' }), 'limit', 'limit', false],
    ['api_error（クレジット）', finishInput({ execution: executionOf({ subtype: 'success', is_error: true, terminal_reason: 'api_error', result: 'Credit balance is too low' }) }), 'failed', 'retry', false],
    ['api_error（認証。result の文）', finishInput({ execution: AUTH_FAILURE }), 'failed', 'auth', false],
    ['api_error（認証。errors の配列）', finishInput({ execution: executionOf({ subtype: 'error_during_execution', is_error: true, terminal_reason: 'api_error', errors: ['authentication_error'] }) }), 'failed', 'auth', false],
    ['subtype が error_max_turns', finishInput({ execution: MAX_TURNS }), 'limit', 'limit', false],
    ['step が failure で、github_token が無い', finishInput({ conclusion: '', hasToken: false }), 'setup-missing', 'app-token', false],
    ['step が failure で、トークンはあるが Claude Code が動いていない', finishInput({ conclusion: '' }), 'failed', 'retry', true],
    ['step が failure で、Claude Code が動いた', finishInput(), 'failed', 'retry', false],
    ['自動レビューより前の step が落ちた', finishInput({ outcome: 'skipped', conclusion: '', hasToken: false }), 'failed', 'retry', false],
    ['execution_file を読めない', finishInput({ execution: { kind: 'unreadable' } }), 'failed', 'retry', false],
    ['result の行が無い', finishInput({ execution: { kind: 'read', last: undefined } }), 'failed', 'retry', false],
    ['ターンの上限を超え、成功の結果で終わった', finishInput({ conclusion: '', execution: OVER_MAX_TURNS }), 'limit', 'limit', false],
    ['成功の結果の後に、保留したインラインコメントの投稿で失敗した', finishInput({ conclusion: 'success', execution: OVER_MAX_TURNS }), 'failed', 'retry', false],
    ['成功の結果の後に、自動レビューより後の step が落ちた', finishInput({ outcome: 'success', conclusion: 'success', execution: OVER_MAX_TURNS }), 'failed', 'retry', false],
    ['ほかの subtype', finishInput({ execution: executionOf({ subtype: 'error_during_execution', is_error: true }) }), 'failed', 'retry', false],
  ])('%s の場合は、表のとおりの結果と次にすることを決める', async (name, input, result, next, shouldCheckActor) => {
    await explains('自動レビューの終了時に、書く内容を決める `decideReviewFinish` のテストです。job と step の結果、Claude Code の実行結果の組み合わせごとに、表のとおりの結果・次にすること・実行者の確認の要否を返すことを確認します。')
    const finish = givenStepSync(`終了時の状況（${name}）がある`, () => input)
    const decision = whenStepSync('書く内容を決める', () => decideReviewFinish(finish))
    thenStepSync(`結果 ${result} と、次にすること ${next} を返す`, () => {
      expect(decision).toEqual({ action: 'write', result, next, shouldCheckActor })
    })
  })

  it('subtype だけでは決めない。subtype が success でも、is_error が真で api_error なら failed にする', async () => {
    await explains('Claude Code の実行結果の判定のテストです。`subtype` が `success` でも、`is_error` が真で終了理由が `api_error` の場合は、結果を `failed`、次にすることを `retry` とすることを確認します。')
    const input = givenStepSync('subtype が success で、is_error が真、終了理由が api_error の実行結果がある', () => finishInput({ execution: SUCCESS_WITH_API_ERROR }))
    const decision = whenStepSync('書く内容を決める', () => decideReviewFinish(input))
    thenStepSync('結果を failed、次にすることを retry とする', () => {
      expect(decision).toMatchObject({ result: 'failed', next: 'retry' })
    })
  })

  it('上限と認証の失敗は、トークンが存在しない場合より先に判定する', async () => {
    await explains('判定の優先順位のテストです。トークンがない場合でも、ターン数の上限なら `limit`、認証の失敗なら `failed` と `auth` を返し、トークンの不足を理由にしないことを確認します。')
    const maxTurns = givenStepSync('トークンが無く、ターン数の上限で止まった 2 種類の実行結果がある', () => [MAX_TURNS, OVER_MAX_TURNS].map(execution => finishInput({ conclusion: '', hasToken: false, execution })))
    const authFailure = givenStepSync('トークンが無く、認証に失敗した実行結果がある', () => finishInput({ hasToken: false, execution: AUTH_FAILURE }))
    const maxTurnsDecisions = whenStepSync('ターン数の上限の場合の、書く内容を決める', () => maxTurns.map(input => decideReviewFinish(input)))
    const authFailureDecision = whenStepSync('認証の失敗の場合の、書く内容を決める', () => decideReviewFinish(authFailure))
    thenStepSync('上限は limit、認証の失敗は failed と auth を返す', () => {
      expect(maxTurnsDecisions).toMatchObject([{ result: 'limit' }, { result: 'limit' }])
      expect(authFailureDecision).toMatchObject({ result: 'failed', next: 'auth' })
    })
  })

  it.for<[string, FinishInput]>([
    ['job も成功', finishInput({ job: 'success', outcome: 'success', conclusion: '' })],
    ['後の step で job が失敗', finishInput({ job: 'failure', outcome: 'success', conclusion: '' })],
  ])('自動レビューの step が成功で conclusion が空の場合（%s）は、ワークフローの食い違いとして書かない', async ([name, input]) => {
    await explains('Actions のワークフローとのずれがある場合のテストです。自動レビューの step が成功なのに `conclusion` が空のとき、コメントを書かず、理由を `workflow-mismatch` として省略することを確認します。')
    const finish = givenStepSync(`自動レビューの step が成功で、conclusion が空の状況（${name}）がある`, () => input)
    const decision = whenStepSync('書く内容を決める', () => decideReviewFinish(finish))
    thenStepSync('コメントを書かず、理由を workflow-mismatch として省略する', () => {
      expect(decision).toEqual({ action: 'skip', reason: 'workflow-mismatch' })
    })
  })

  it('job と自動レビューの step が success の場合は、指摘の一覧の有無を確認する', async () => {
    await explains('自動レビューが成功で終了した場合のテストです。コメントを書くかを決めるため、指摘の一覧の有無を確認する `check-findings` を返すことを確認します。')
    const finish = givenStepSync('job と自動レビューの step が成功した状況がある', () => finishInput({ job: 'success', outcome: 'success', conclusion: 'success' }))
    const decision = whenStepSync('書く内容を決める', () => decideReviewFinish(finish))
    thenStepSync('check-findings を返す', () => {
      expect(decision).toEqual({ action: 'check-findings' })
    })
  })

  it('PR の確認で自動レビューの step を省略した場合は、コメントを書かない', async () => {
    await explains('job が成功し、自動レビューの step を省略した場合のテストです。コメントを書かず、理由を `job-succeeded` として省略することを確認します。')
    const finish = givenStepSync('job が成功し、自動レビューの step を省略した状況がある', () => finishInput({ job: 'success', outcome: 'skipped', conclusion: '', hasToken: false }))
    const decision = whenStepSync('書く内容を決める', () => decideReviewFinish(finish))
    thenStepSync('コメントを書かず、理由を job-succeeded として省略する', () => {
      expect(decision).toEqual({ action: 'skip', reason: 'job-succeeded' })
    })
  })

  it('setup-missing は、step が failure でトークンが存在しない場合だけ返す', async () => {
    await explains('`setup-missing` を返さない場合のテストです。トークンがなくても step が失敗していない場合や、step が失敗してもトークンがある場合は、`setup-missing` にならないことを確認します。')
    const inputs = givenStepSync('step が失敗していない場合や、トークンがある場合を含む入力の組み合わせがある', () => [
      finishInput(),
      finishInput({ hasToken: false, outcome: 'skipped' }),
      finishInput({ job: 'cancelled', outcome: 'cancelled', hasToken: false }),
      finishInput({ execution: { kind: 'unreadable' } }),
    ])
    const results = whenStepSync('入力ごとに書く内容を決める', () => inputs.map(input => decideReviewFinish(input)))
    thenStepSync('どの入力も setup-missing にならない', () => {
      expect(results.filter(decision => decision.action === 'write' && decision.result === 'setup-missing')).toEqual([])
    })
  })
})

describe('stopLocationOf', () => {
  const since = new Date('2026-11-17T10:00:00Z')

  it.each<[string, readonly { body: string, createdAt: string }[], StopLocation]>([
    ['since より後の F-NN のインラインコメントがあれば、投稿した後', [{ body: '**F-01** [tech] 型が違う', createdAt: '2026-11-17T10:05:00Z' }], 'after-inline'],
    ['since より前の指摘は数えない', [{ body: '**F-01** [tech] 前の実行', createdAt: '2026-11-17T09:59:59Z' }], 'before-findings'],
    ['F-NN で始まらないコメントは数えない', [{ body: 'nit: **F-01**', createdAt: '2026-11-17T10:05:00Z' }], 'before-findings'],
    ['コメントが無ければ、投稿する前', [], 'before-findings'],
  ])('止まった場所は、%s', async (name, comments, location) => {
    await explains('止まった場所を、既存のコメントから判断する `stopLocationOf` のテストです。実行の開始時刻より後で、`F-NN` で始まるインラインコメントがある場合だけ、投稿した後（`after-inline`）になり、それ以外は `before-findings` になることを確認します。')
    const existing = givenStepSync(`既存のコメントの状況（${name}）がある`, () => comments)
    const found = whenStepSync('止まった場所を判断する', () => stopLocationOf(existing, since))
    thenStepSync(`止まった場所 ${location} を返す`, () => {
      expect(found).toBe(location)
    })
  })

  it('since が存在しなければ、止まった場所を unknown とする', async () => {
    await explains('開始時刻が指定されていない場合の、`stopLocationOf` のテストです。`since` が `undefined` のとき、止まった場所を `unknown` として返すことを確認します。')
    const comments = givenStepSync('開始時刻が指定されておらず、F-01 のインラインコメントがある', () => [{ body: '**F-01** [tech] x', createdAt: '2026-11-17T10:05:00Z' }])
    const found = whenStepSync('止まった場所を判断する', () => stopLocationOf(comments, undefined))
    thenStepSync('止まった場所を unknown として返す', () => {
      expect(found).toBe('unknown')
    })
  })
})

describe('目印', () => {
  const run = { runId: '44040534751', attempt: '1' }

  it('実行の ID と試行の番号を入れた、画面に表示されないコメントの行を返す', async () => {
    await explains('止まったことを知らせるコメントの目印を作る、`stoppedMarker` のテストです。実行の ID と試行の番号を含む、画面に表示されない HTML コメントの行を返すことを確認します。')
    const given = givenStepSync('実行の ID 44040534751 と、試行の番号 1 がある', () => run)
    const marker = whenStepSync('止まったことを知らせるコメントの目印を作る', () => stoppedMarker(given))
    thenStepSync('実行の ID と試行の番号を含む、HTML コメントの行を返す', () => {
      expect(marker).toBe('<!-- pecot-review-stopped run=44040534751 attempt=1 -->')
    })
  })

  it('Bot のコメントが同じ実行と同じ試行の目印を持てば、書き込み済みとみなす', async () => {
    await explains('目印の有無を判定する `hasStoppedMarker` のテストです。Bot のコメントに、同じ実行と同じ試行の目印が含まれる場合に、真を返すことを確認します。')
    const comments = givenStepSync('同じ実行と同じ試行の目印を持つ Bot のコメントがある', () => [{ body: `x\n${stoppedMarker(run)}\n`, userType: 'Bot' }])
    const isWritten = whenStepSync('目印が書き込み済みかを判定する', () => hasStoppedMarker(comments, run))
    thenStepSync('書き込み済みとみなす', () => {
      expect(isWritten).toBe(true)
    })
  })

  it('re-run で試行の番号が異なれば、書き込み済みとみなさない', async () => {
    await explains('再実行した場合の、`hasStoppedMarker` のテストです。目印の試行の番号が現在と異なる場合に、書き込み済みとみなさず、偽を返すことを確認します。')
    const comments = givenStepSync('試行の番号 1 の目印を持つ Bot のコメントがある', () => [{ body: stoppedMarker(run), userType: 'Bot' }])
    const isWritten = whenStepSync('試行の番号 2 で、目印が書き込み済みかを判定する', () => hasStoppedMarker(comments, { ...run, attempt: '2' }))
    thenStepSync('書き込み済みとみなさない', () => {
      expect(isWritten).toBe(false)
    })
  })

  it('人が書いた目印は、書き込み済みに数えない', async () => {
    await explains('コメントの投稿者の種別の、`hasStoppedMarker` のテストです。投稿者が人（`User`）の場合は、同じ目印があっても、偽を返すことを確認します。')
    const comments = givenStepSync('同じ実行と同じ試行の目印を持つ、人のコメントがある', () => [{ body: stoppedMarker(run), userType: 'User' }])
    const isWritten = whenStepSync('目印が書き込み済みかを判定する', () => hasStoppedMarker(comments, run))
    thenStepSync('書き込み済みとみなさない', () => {
      expect(isWritten).toBe(false)
    })
  })
})

describe('hasPostedFindings', () => {
  const since = new Date('2026-11-17T10:00:00Z')
  const list = { body: '## Findings\n\n指摘 0 件', userType: 'Bot', createdAt: '2026-11-17T09:00:00Z', updatedAt: '2026-11-17T09:00:00Z' }

  it.for<[string, Parameters<typeof hasPostedFindings>[0], Date | undefined, boolean]>([
    ['since と同じ秒に投稿した一覧', [{ ...list, createdAt: '2026-11-17T10:00:00Z', updatedAt: '2026-11-17T10:00:00Z' }], since, true],
    ['since より前に投稿し、後で更新した一覧', [{ ...list, updatedAt: '2026-11-17T10:05:00Z' }], since, true],
    ['since より前に投稿した一覧だけ', [list], since, false],
    ['since が無く、一覧がある', [list], undefined, true],
    ['since が無く、一覧も無い', [], undefined, false],
    ['人が投稿した ## Findings', [{ ...list, userType: 'User', createdAt: '2026-11-17T10:05:00Z' }], since, false],
    ['途中に ## Findings がある bot のコメント', [{ ...list, body: '結果\n## Findings', createdAt: '2026-11-17T10:05:00Z' }], since, false],
  ])('%s の場合に、今回の一覧があるかを返す', async ([name, comments, start, expected]) => {
    await explains('今回のレビューが指摘の一覧を投稿したかを判定する `hasPostedFindings` のテストです。レビューの開始時刻以降に作成か更新された、bot の `## Findings` で始まるコメントだけを数えることを確認します。')
    const existing = givenStepSync(`PR のコメント（${name}）がある`, () => comments)
    const isPosted = whenStepSync('今回の一覧があるかを判定する', () => hasPostedFindings(existing, start))
    thenStepSync(`${String(expected)} を返す`, () => {
      expect(isPosted).toBe(expected)
    })
  })
})

describe('willReviewOnPush', () => {
  const run = { runId: '7', attempt: '1' }

  it.for<[string, Parameters<typeof willReviewOnPush>[0], boolean]>([
    ['コメントが無い', [], true],
    ['一覧が無いことを知らせるコメントだけ', [{ body: notPostedMarker(run), userType: 'Bot' }], true],
    ['人の ## Findings だけ', [{ body: '## Findings', userType: 'User' }], true],
    ['bot の指摘の一覧', [{ body: '## Findings', userType: 'Bot' }], false],
    ['レビューの停止のコメント', [{ body: stoppedMarker(run), userType: 'Bot' }], false],
  ])('PR のコメントが「%s」の場合に、次の push でレビューするかを返す', async ([name, comments, expected]) => {
    await explains('次の push でもう一度レビューするかを判定する `willReviewOnPush` のテストです。bot の指摘の一覧か、レビューの停止のコメントがある場合だけ、偽を返すことを確認します。')
    const existing = givenStepSync(`PR のコメント（${name}）がある`, () => comments)
    const isReviewed = whenStepSync('次の push でレビューするかを判定する', () => willReviewOnPush(existing))
    thenStepSync(`${String(expected)} を返す`, () => {
      expect(isReviewed).toBe(expected)
    })
  })
})

describe('renderReviewNotPosted', () => {
  // packages/pecot-actions/src/templates/review-not-posted.md の、プレースホルダのある行を写す
  const template = '- 指摘の一覧: <指摘の一覧>\n- 対処方法: <対処方法>\n'

  it('指摘の一覧・対処方法・目印を、本文に書く', async () => {
    await explains('指摘の一覧が無いことを知らせる本文を作る `renderReviewNotPosted` のテストです。次の push でレビューする場合に、push とコメントの 2 つの方法と、目印の行を出力することを確認します。')
    const values = givenStepSync('次の push でレビューする PR と、インラインコメントだけの指摘がある', () => ({ location: 'after-inline', isReviewedOnPush: true, triggerPhrase: '@my-bot review', run: { runId: '7', attempt: '2' } }) satisfies ReviewNotPostedValues)
    const body = whenStepSync('コメントの本文を作る', () => renderReviewNotPosted(template, values))
    thenStepSync('指摘の一覧・対処方法・目印の行を返す', () => {
      expect(body).toBe('- 指摘の一覧: 未投稿（インラインコメントは投稿済み）\n- 対処方法: PR のブランチに commit を push するか、PR に `@my-bot review` とコメントしてください。\n\n<!-- pecot-review-not-posted run=7 attempt=2 -->\n')
      expect(hasNotPostedMarker([{ body, userType: 'Bot' }], values.run)).toBe(true)
      expect(hasStoppedMarker([{ body, userType: 'Bot' }], values.run)).toBe(false)
    })
  })

  it('プレースホルダを、すべてテンプレートの行から置き換える', async () => {
    await explains('`renderReviewNotPosted` のプレースホルダのテストです。`REVIEW_NOT_POSTED_PLACEHOLDERS` の文字列が、本文に残らないことを確認します。')
    const values = givenStepSync('次の push ではレビューしない PR がある', () => ({ location: 'unknown', isReviewedOnPush: false, triggerPhrase: '@my-bot review' }) satisfies ReviewNotPostedValues)
    const body = whenStepSync('コメントの本文を作る', () => renderReviewNotPosted(template, values))
    thenStepSync('プレースホルダと push の方法を含まない本文を返す', () => {
      for (const placeholder of Object.values(REVIEW_NOT_POSTED_PLACEHOLDERS)) expect(body).not.toContain(placeholder)
      expect(body).not.toContain('push')
    })
  })
})

describe('renderReviewStopped', () => {
  it('テンプレートの本文が、埋めるプレースホルダをすべて含む', async () => {
    await explains('止まったことを知らせるコメントのテンプレートのテストです。本文が、`renderReviewStopped` で埋めるプレースホルダをすべて含むことを確認します。')
    const template = givenStepSync('止まったことを知らせるコメントのテンプレートの本文がある', () => TEMPLATE_BODY)
    const placeholders = whenStepSync('埋めるプレースホルダの一覧を読む', () => Object.values(REVIEW_STOPPED_PLACEHOLDERS))
    thenStepSync('本文がプレースホルダをすべて含む', () => {
      for (const placeholder of placeholders) expect(template).toContain(placeholder)
    })
  })

  it('原因・指摘の一覧・対処方法・目印を、本文に書く', async () => {
    await explains('上限で止まった場合の本文のテストです。見出し・原因・指摘の一覧・対処方法・目印の行が、期待どおりの文面で出力されることを確認します。')
    const values = givenStepSync('上限で止まり、インラインコメントの投稿後だった状況がある', (): ReviewStoppedValues => ({ next: 'limit', location: 'after-inline', triggerPhrase: '@my-bot review', run: { runId: '7', attempt: '2' } }))
    const body = whenStepSync('コメントの本文を作る', () => renderReviewStopped(TEMPLATE_BODY, values))
    thenStepSync('見出し・原因・指摘の一覧・対処方法・目印の行を、この順に並べた本文を返す', () => {
      expect(body).toBe([
        '## Review stopped — 自動レビューが停止しました',
        '',
        '- 原因: ターン数または実行時間の上限に達しました。',
        '- 指摘の一覧: 未投稿（インラインコメントは投稿済み）',
        '- 対処方法: 変数 `PECOT_REVIEW_MAX_TURNS`（ターン数）または `PECOT_REVIEW_TIMEOUT_MINUTES`（分）の値を大きくしてください。その後、PR に `@my-bot review` とコメントしてください。',
        '',
        '<!-- pecot-review-stopped run=7 attempt=2 -->',
        '',
      ].join('\n'))
    })
  })

  it('合言葉の改行と続く空白を 1 つの空白にまとめ、バッククォートを引用符に替えて、1 行のコードとして書く', async () => {
    await explains('改行とバッククォートを含む合言葉の本文のテストです。改行と続く空白を 1 つの空白にまとめ、バッククォートを引用符に替えた 1 行のコードとして、本文に含めることを確認します。')
    const values = givenStepSync('改行とバッククォートを含む合言葉がある', (): ReviewStoppedValues => ({ next: 'retry', location: 'before-findings', triggerPhrase: '@my-bot\n  `review`' }))
    const body = whenStepSync('コメントの本文を作る', () => renderReviewStopped(TEMPLATE_BODY, values))
    thenStepSync('合言葉を 1 行のコードとして含める', () => {
      expect(body).toContain('PR に `@my-bot \'review\'` とコメントしてください')
    })
  })
})
