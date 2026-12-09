// review finish の結果の決め方と、止まったことを知らせるコメントの本文を確かめる。
// 表は actions の定義書（`actions/interface/authored.yaml`）の review-finish。

import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { stripFrontmatter, stripLeadingHtmlComment } from '../frontmatter.js'
import { decideReviewFinish, hasStoppedMarker, readExecution, renderReviewStopped, REVIEW_STOPPED_PLACEHOLDERS, stopLocationOf, stoppedMarker } from '../review-finish.js'
import type { ExecutionReading, FinishInput, JobStatus, NextStep, ReviewOutcome, ReviewStoppedValues, StopLocation, StoppedResult } from '../review-finish.js'
import { extractSectionsFromTemplate, validateBodyStyle, validateHeadingSummaries, validateSections } from '../sections.js'

// actions/src/templates/review-stopped.md を写す。実物がプレースホルダを持ち検証を通すことは、actions の review-stopped-template.test.ts が確かめる
const TEMPLATE = '---\ntemplate: review-stopped\n---\n\n## Review stopped — <止まった理由を1行で>\n\n- 結果 — <結果>\n- 止まった場所 — <止まった場所>\n- 次にすること — <次にすること>\n'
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
    ['subtype が success でも、api_error でない（上限を超えたターン数）', finishInput({ execution: executionOf({ subtype: 'success', is_error: false, num_turns: 99 }) }), 'failed', 'retry', false],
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
    const maxTurns = givenStepSync('トークンが無く、ターン数の上限で止まった実行結果がある', () => finishInput({ hasToken: false, execution: MAX_TURNS }))
    const authFailure = givenStepSync('トークンが無く、認証に失敗した実行結果がある', () => finishInput({ hasToken: false, execution: AUTH_FAILURE }))
    const maxTurnsDecision = whenStepSync('ターン数の上限の場合の、書く内容を決める', () => decideReviewFinish(maxTurns))
    const authFailureDecision = whenStepSync('認証の失敗の場合の、書く内容を決める', () => decideReviewFinish(authFailure))
    thenStepSync('上限は limit、認証の失敗は failed と auth を返す', () => {
      expect(maxTurnsDecision).toMatchObject({ result: 'limit' })
      expect(authFailureDecision).toMatchObject({ result: 'failed', next: 'auth' })
    })
  })

  it.for<[string, FinishInput]>([
    ['job も成功', finishInput({ job: 'success', outcome: 'success', conclusion: '' })],
    ['後の step で job が失敗', finishInput({ job: 'failure', outcome: 'success', conclusion: '' })],
  ])('自動レビューの step が成功で conclusion が空の場合（%s）は、雛形の食い違いとして書かない', async ([name, input]) => {
    await explains('Actions の雛形とのずれがある場合のテストです。自動レビューの step が成功なのに `conclusion` が空のとき、コメントを書かず、理由を `workflow-mismatch` として省略することを確認します。')
    const finish = givenStepSync(`自動レビューの step が成功で、conclusion が空の状況（${name}）がある`, () => input)
    const decision = whenStepSync('書く内容を決める', () => decideReviewFinish(finish))
    thenStepSync('コメントを書かず、理由を workflow-mismatch として省略する', () => {
      expect(decision).toEqual({ action: 'skip', reason: 'workflow-mismatch' })
    })
  })

  it.for<[string, FinishInput]>([
    ['レビューを終えた', finishInput({ job: 'success', outcome: 'success', conclusion: 'success' })],
    ['PR の確かめで飛ばした', finishInput({ job: 'success', outcome: 'skipped', conclusion: '', hasToken: false })],
  ])('job が success の場合（%s）は、コメントを書かない', async ([name, input]) => {
    await explains('job が成功している場合のテストです。レビューを終えた場合と、PR の確認で step を省略した場合のどちらでも、コメントを書かず、理由を `job-succeeded` として省略することを確認します。')
    const finish = givenStepSync(`job が成功した状況（${name}）がある`, () => input)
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

describe('renderReviewStopped', () => {
  const sections = extractSectionsFromTemplate(TEMPLATE)

  it('テンプレートの本文が、埋めるプレースホルダをすべて含む', async () => {
    await explains('止まったことを知らせるコメントのテンプレートのテストです。本文が、`renderReviewStopped` で埋めるプレースホルダをすべて含むことを確認します。')
    const template = givenStepSync('止まったことを知らせるコメントのテンプレートの本文がある', () => TEMPLATE_BODY)
    const placeholders = whenStepSync('埋めるプレースホルダの一覧を読む', () => Object.values(REVIEW_STOPPED_PLACEHOLDERS))
    thenStepSync('本文がプレースホルダをすべて含む', () => {
      for (const placeholder of placeholders) expect(template).toContain(placeholder)
    })
  })

  it.each<ReviewStoppedValues>([
    { result: 'failed', next: 'retry', location: 'before-findings', triggerPhrase: '@pecotbot review' },
    { result: 'failed', next: 'auth', location: 'unknown', triggerPhrase: '@pecotbot review', run: { runId: '1', attempt: '1' } },
    { result: 'limit', next: 'limit', location: 'after-inline', triggerPhrase: '@my-bot review', run: { runId: '2', attempt: '3' } },
    { result: 'setup-missing', next: 'app-token', location: 'before-findings', triggerPhrase: '@pecotbot review' },
    { result: 'setup-missing', next: 'app-token', location: 'unknown', triggerPhrase: '@<X> `Y` review' },
    { result: 'setup-missing', next: 'app-token', location: 'unknown', triggerPhrase: '@pecotbot\nreview' },
  ])('%$ 番目の例（$result と $next）の本文は、テンプレートの検証を通る', async (values) => {
    await explains('コメントの本文を作る `renderReviewStopped` のテストです。結果・次にすること・止まった場所・合言葉の組み合わせごとに、作った本文がテンプレートの節・見出し・書式の検証を通ることを確認します。')
    const input = givenStepSync(`結果 ${values.result} と、次にすること ${values.next} がある`, () => values)
    const body = whenStepSync('コメントの本文を作る', () => renderReviewStopped(TEMPLATE_BODY, input))
    thenStepSync('テンプレートの節・見出し・書式の検証を通る', () => {
      expect(validateSections(body, sections)).toEqual([])
      expect(validateHeadingSummaries(body, sections)).toEqual([])
      expect(validateBodyStyle(body)).toEqual([])
    })
  })

  it('結果・止まった場所・次にすることと目印を、本文に書く', async () => {
    await explains('上限で止まった場合の本文のテストです。見出し・結果・止まった場所・次にすること・目印の行が、期待どおりの文面で出力されることを確認します。')
    const values = givenStepSync('上限で止まり、インラインコメントの投稿後だった状況がある', (): ReviewStoppedValues => ({ result: 'limit', next: 'limit', location: 'after-inline', triggerPhrase: '@my-bot review', run: { runId: '7', attempt: '2' } }))
    const body = whenStepSync('コメントの本文を作る', () => renderReviewStopped(TEMPLATE_BODY, values))
    thenStepSync('見出し・結果・止まった場所・次にすること・目印の行を、この順に並べた本文を返す', () => {
      expect(body).toBe([
        '## Review stopped — 自動レビューがターンか時間の上限で止まった',
        '',
        '- 結果 — `limit`（ターンか時間の上限で止まった）',
        '- 止まった場所 — インラインコメントを投稿した後（指摘の一覧はまだ無い）',
        '- 次にすること — 変数 `PECOT_REVIEW_MAX_TURNS`・`PECOT_REVIEW_TIMEOUT_MINUTES` で上限を上げる。その後、PR に `@my-bot review` とコメントして起動し直す',
        '',
        '<!-- pecot-review-stopped run=7 attempt=2 -->',
        '',
      ].join('\n'))
    })
  })

  it('合言葉の改行と続く空白を 1 つの空白にまとめ、バッククォートを引用符に替えて、1 行のコードとして書く', async () => {
    await explains('改行とバッククォートを含む合言葉の本文のテストです。改行と続く空白を 1 つの空白にまとめ、バッククォートを引用符に替えた 1 行のコードとして、本文に含めることを確認します。')
    const values = givenStepSync('改行とバッククォートを含む合言葉がある', (): ReviewStoppedValues => ({ result: 'failed', next: 'retry', location: 'before-findings', triggerPhrase: '@my-bot\n  `review`' }))
    const body = whenStepSync('コメントの本文を作る', () => renderReviewStopped(TEMPLATE_BODY, values))
    thenStepSync('合言葉を 1 行のコードとして含める', () => {
      expect(body).toContain('PR に `@my-bot \'review\'` とコメントして起動し直す')
    })
  })
})
