/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// review-finish の action を、inputs を置いてプロセス内で呼んで確かめる。GitHub はサーバのテストダブルにする。
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { main } from '../../src/review-finish.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../libs/workflow-core/tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../../libs/workflow-core/tests/_helpers/temporary.js'
import type { RecordedRequest, ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { notStopped, runLimitedAtEach } from '../_helpers/rate-limit-case.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { runActionCase, startGithub } from '../_helpers/action-case.js'
import type { ActionResult } from '../_helpers/action-case.js'

testFeature('PA-ACTION-REVIEW_FINISH')

useIsolatedEnvironment()

const TOKEN = 'ghs_secret-token-value'
const PR = '/repos/acme/demo/pulls/11'
const COMMENTS = '/repos/acme/demo/issues/11/comments'
const REVIEW_COMMENTS = '/repos/acme/demo/pulls/11/comments'
const COMMENT_URL = 'https://github.com/acme/demo/pull/11#issuecomment-1'

// since より前に投稿された指摘の一覧
const EARLIER_LIST = { body: '## Findings\n\n指摘 0 件', user: { type: 'Bot' }, created_at: '2026-11-17T09:00:00Z', updated_at: '2026-11-17T09:00:00Z' }

type Inputs = Readonly<Record<string, string | undefined>>

// 後始末の step が渡す値の組。conclusion は、Claude Code が動かなかった run では空
function ensureInputs(job: string, outcome: string, conclusion: string, token: 'true' | 'false'): Inputs {
  return { 'job-status': job, 'review-outcome': outcome, 'review-conclusion': conclusion, 'review-has-token': token }
}

const FAILED_RUN = ensureInputs('failure', 'failure', 'failure', 'true')
const CANCELLED_RUN = ensureInputs('cancelled', 'cancelled', '', 'true')
const NOT_STARTED_RUN = ensureInputs('failure', 'failure', '', 'true')
const NO_TOKEN_RUN = ensureInputs('failure', 'failure', '', 'false')
const SUCCEEDED_RUN = ensureInputs('success', 'success', 'success', 'true')

async function finish(inputs: Inputs): Promise<ActionResult> {
  return await whenStep('review-finish の action を呼び出す', async () => await runActionCase(main, { token: TOKEN, pr: '11', ...inputs }))
}

// 置いた環境変数の組を返す
function prepare(environment: Readonly<Record<string, string | undefined>> = {}): Readonly<Record<string, string | undefined>> {
  const values = { GITHUB_REPOSITORY: 'acme/demo', GITHUB_RUN_ID: '500', GITHUB_RUN_ATTEMPT: '1', GITHUB_ACTOR: 'alice', ...environment }
  setEnvironment(values)
  return values
}

function pullRequest(state = 'open'): ResponseRule {
  return { match: { method: 'GET', path: PR }, respond: { status: 200, body: { number: 11, state } }, times: 1 }
}

function comments(body: readonly unknown[] = []): ResponseRule {
  return { match: { method: 'GET', path: COMMENTS }, respond: { status: 200, body }, times: 1 }
}

function reviewComments(body: readonly unknown[] = []): ResponseRule {
  return { match: { method: 'GET', path: REVIEW_COMMENTS }, respond: { status: 200, body }, times: 1 }
}

function permission(value: string): ResponseRule {
  return { match: { method: 'GET', path: '/repos/acme/demo/collaborators/alice/permission' }, respond: { status: 200, body: { permission: value } }, times: 1 }
}

const POSTED: ResponseRule = { match: { method: 'POST', path: COMMENTS }, respond: { status: 201, body: { id: 1, html_url: COMMENT_URL } }, times: 1 }

function postedBody(requests: readonly RecordedRequest[]): string {
  const posted = requests.find(request => request.type === 'rest' && request.method === 'POST' && request.path === COMMENTS)
  if (posted?.type !== 'rest') throw new Error('コメントを書いていません')
  const sent = posted.body
  if (typeof sent !== 'object' || sent === null || !('body' in sent) || typeof sent.body !== 'string') throw new TypeError('コメントの本文がありません')
  return sent.body
}

function hasPosted(requests: readonly RecordedRequest[]): boolean {
  return requests.some(request => request.type === 'rest' && request.method === 'POST')
}

function executionFile(lines: readonly unknown[]): string {
  const file = path.join(makeTemporaryDirectory('pecot-review-finish-'), 'execution.json')
  writeFileSync(file, JSON.stringify(lines), 'utf8')
  return file
}

describe('review finish', () => {
  it('job の failure で同じ実行のコメントが無いと、failed のコメントを 1 つ書き、URL を標準出力に出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-01')
    await verifies(context, 'PA-REVIEW-FINISH-14')
    await explains('`review-finish` の action が停止を知らせるコメントを作成する基本の動作のテストです。job が `failure` で同じ実行のコメントが存在しない場合に、`failed` のコメントを 1 件作成し、その URL を標準出力に出すことを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const file = givenStepSync('実行のファイルを作成する', () => executionFile([{ type: 'result', subtype: 'error_during_execution', is_error: true }]))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    const outcome = await finish({ ...FAILED_RUN, 'execution-file': file })
    await thenStep('failed のコメントを 1 つ書き、URL を標準出力に出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: `${COMMENT_URL}\n`, stderr: 'created: stopped-review comment (failed) on PR acme/demo#11\n' })
      const body = postedBody(github.requests())
      expect(body).toContain('- 原因: 実行中にエラーが発生しました。')
      expect(body).toContain('- 指摘の一覧: 不明\n')
      expect(body).toContain('<!-- pecot-review-stopped run=500 attempt=1 -->')
      expect(`${outcome.stdout}${outcome.stderr}${body}`).not.toContain(TOKEN)
    })
  })

  it('pr に owner/repo/N を渡すと、そのリポの PR に書く', async () => {
    await explains('`review-finish` の action の input `pr` のテストです。`GITHUB_REPOSITORY` と異なるリポの `acme/demo/11` を渡した場合に、そのリポの PR を読んでコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ GITHUB_REPOSITORY: 'acme/other' }))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    const outcome = await finish({ ...CANCELLED_RUN, pr: 'acme/demo/11' })
    await thenStep('コメントを書く', () => {
      expect(outcome.code).toBe(0)
      expect(hasPosted(github.requests())).toBe(true)
    })
  })

  it('同じ実行・同じ試行の目印を持つ bot のコメントがあると、書かずに skipped の行を出して 0 で終わる', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-02')
    await explains('`review-finish` の action の重複防止のテストです。同じ実行・同じ試行を示す `<!-- pecot-review-stopped … -->` を持つ bot のコメントが存在する場合に、`skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([{ body: 'x\n<!-- pecot-review-stopped run=500 attempt=1 -->', user: { type: 'Bot' } }])]))

    const outcome = await finish(CANCELLED_RUN)
    await thenStep('書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: stopped-review comment on PR acme/demo#11 (this run already posted one)\n' })
      expect(hasPosted(github.requests())).toBe(false)
    })
  })

  it('re-run で試行の番号が違うと、前の試行の目印があっても書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-02')
    await explains('`review-finish` の action の重複防止のテストです。re-run で試行の番号が前回と異なる場合に、前回の試行を示すコメントが存在しても、新しい試行の番号を付けたコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ GITHUB_RUN_ATTEMPT: '2' }))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([{ body: '<!-- pecot-review-stopped run=500 attempt=1 -->', user: { type: 'Bot' } }]), POSTED]))

    const outcome = await finish(CANCELLED_RUN)
    await thenStep('新しい試行の目印を付けたコメントを書く', () => {
      expect(outcome.code).toBe(0)
      expect(postedBody(github.requests())).toContain('<!-- pecot-review-stopped run=500 attempt=2 -->')
    })
  })

  it('人が書いた目印は数えず、書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-02')
    await explains('`review-finish` の action の重複防止のテストです。人が書いたコメントに同じ実行を示す `<!-- pecot-review-stopped … -->` が含まれていても、重複とみなさずコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([{ body: '<!-- pecot-review-stopped run=500 attempt=1 -->', user: { type: 'User' } }]), POSTED]))

    await finish(CANCELLED_RUN)
    await thenStep('コメントを書く', () => {
      expect(hasPosted(github.requests())).toBe(true)
    })
  })

  it('job の cancelled で呼ぶと、limit のコメントを書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-03')
    await explains('`review-finish` の action の `limit` のテストです。input の `job-status` に `cancelled` を渡した場合に、ターンまたは時間の上限で止まったことを示す `limit` のコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    const outcome = await finish(CANCELLED_RUN)
    await thenStep('limit のコメントを書く', () => {
      expect(outcome.stderr).toBe('created: stopped-review comment (limit) on PR acme/demo#11\n')
      expect(postedBody(github.requests())).toContain('- 原因: ターン数または実行時間の上限に達しました。')
    })
  })

  it('実行のファイルの最後の result が error_max_turns だと、limit のコメントを書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-04')
    await explains('`review-finish` の action の `limit` のテストです。実行ファイルの最後の `result` が `error_max_turns` の場合に、`limit` のコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const file = givenStepSync('実行のファイルを作成する', () => executionFile([{ type: 'result', subtype: 'error_max_turns', is_error: true, terminal_reason: 'max_turns' }]))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    await finish({ ...FAILED_RUN, 'execution-file': file })
    await thenStep('limit のコメントを書く', () => {
      expect(postedBody(github.requests())).toContain('- 原因: ターン数または実行時間の上限に達しました。')
    })
  })

  it('実行のファイルの最後の result が api_error の認証の失敗だと、トークンを作り直す手順を添えた failed のコメントを書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-05')
    await explains('`review-finish` の action の認証失敗のテストです。実行ファイルの最後の `result` が `api_error` の認証失敗の場合に、トークンを作り直す手順を含む `failed` のコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const file = givenStepSync('実行のファイルを作成する', () => executionFile([{ type: 'result', subtype: 'success', is_error: true, terminal_reason: 'api_error', result: 'API Error: Token exchange failed with status 401: {"error":{"type":"authentication_error"}}' }]))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    await finish({ ...FAILED_RUN, 'execution-file': file })
    await thenStep('トークンを作り直す手順を添えた failed のコメントを書く', () => {
      const body = postedBody(github.requests())
      expect(body).toContain('- 原因: モデルの認証に失敗しました。')
      expect(body).toContain('`claude setup-token` でトークンを作成し')
    })
  })

  it('自動レビューの step が failure で github_token が無いと、App を入れる手順を添えた setup-missing のコメントを書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-06')
    await explains('`review-finish` の action の `setup-missing` のテストです。step が `failure` で `github_token` が存在しない場合に、GitHub App の導入手順を含む `setup-missing` のコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    await finish(NO_TOKEN_RUN)
    await thenStep('App を入れる手順を添えた setup-missing のコメントを書く', () => {
      const body = postedBody(github.requests())
      expect(body).toContain('- 原因: Claude の GitHub App のトークンを取得できませんでした。')
      expect(body).toContain('リポジトリに Claude の GitHub App をインストールしてください。')
    })
  })

  it('Claude Code が動かずに step が落ち、起動した人が write の権限を持たないと、書かずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-07')
    await explains('`review-finish` の action の権限判定のテストです。Claude Code が未起動で step が失敗し、起動した人が `write` の権限を持たない場合に、コメントを作成せず `skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), permission('read')]))

    const outcome = await finish(NOT_STARTED_RUN)
    await thenStep('書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: stopped-review comment on PR acme/demo#11 (the actor has no write permission)\n' })
      expect(hasPosted(github.requests())).toBe(false)
    })
  })

  it('Claude Code が動かずに step が落ち、起動した人が write の権限を持つと、failed のコメントを書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-07')
    await explains('`review-finish` の action の権限判定のテストです。Claude Code が起動せずに step が失敗し、起動した人が `write` の権限を持つ場合に、`failed` のコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), permission('write'), comments(), POSTED]))

    await finish(NOT_STARTED_RUN)
    await thenStep('failed のコメントを書く', () => {
      expect(postedBody(github.requests())).toContain('- 原因: 実行中にエラーが発生しました。')
    })
  })

  it('起動した人の権限を読めないと、warning の行を出して書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-17')
    await explains('`review-finish` の action の権限取得に失敗した場合のテストです。起動した人の権限を取得できない場合に、`warning` の行を表示したうえで、コメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const denied: ResponseRule = { match: { method: 'GET', path: '/repos/acme/demo/collaborators/alice/permission' }, respond: { status: 403, body: { message: 'Resource not accessible by integration' } }, times: 1 }
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), denied, comments(), POSTED]))

    const outcome = await finish(NOT_STARTED_RUN)
    await thenStep('warning の行を出し、failed のコメントを書く', () => {
      expect(outcome.code).toBe(0)
      expect(outcome.stderr).toBe('warning: could not read the permission of alice: access denied\ncreated: stopped-review comment (failed) on PR acme/demo#11\n')
      expect(hasPosted(github.requests())).toBe(true)
    })
  })

  it('起動した人の名前が [bot] で終わると、権限を読まずに書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-07')
    await explains('`review-finish` の action の権限判定のテストです。起動した人の名前が `[bot]` で終わる場合に、権限を取得せずにコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ GITHUB_ACTOR: 'renovate[bot]' }))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    const outcome = await finish(NOT_STARTED_RUN)
    await thenStep('権限を読まずにコメントを書く', () => {
      expect(outcome.stderr).toBe('created: stopped-review comment (failed) on PR acme/demo#11\n')
      expect(github.requests().some(request => request.type === 'rest' && request.path.includes('/collaborators/'))).toBe(false)
    })
  })

  it('job の success で、自動レビューの step が skipped だと、PR を読まずに、書かずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-09')
    await explains('`review-finish` の action の、自動レビューを省略した場合のテストです。`job-status` が `success`、`review-outcome` が `skipped` の場合に、PR を取得せず、`skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([]))

    const outcome = await finish(ensureInputs('success', 'skipped', '', 'false'))
    await thenStep('PR を読まず、書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: stopped-review comment on PR acme/demo#11 (the job succeeded)\n' })
      expect(github.requests()).toEqual([])
    })
  })

  it('自動レビューが成功し、since 以降に更新された指摘の一覧があると、書かずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-20')
    await explains('`review-finish` の action の、自動レビューが指摘の一覧を投稿した場合のテストです。input の `since` 以降に更新された bot の `## Findings` のコメントがある場合に、コメントを作成せず、`skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('指摘の一覧の応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([{ body: '## Findings\n\n指摘 0 件', user: { type: 'Bot' }, created_at: '2026-11-17T09:00:00Z', updated_at: '2026-11-17T10:05:00Z' }])]))

    const outcome = await finish({ ...SUCCEEDED_RUN, since: '2026-11-17T10:00:00Z' })
    await thenStep('書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: missing-findings comment on PR acme/demo#11 (the review posted its list of findings)\n' })
      expect(hasPosted(github.requests())).toBe(false)
    })
  })

  it('自動レビューが成功し、指摘の一覧が無いと、一覧が無いことを知らせるコメントを書き、URL を出して 0 で終わる', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-21')
    await explains('`review-finish` の action の、自動レビューが指摘の一覧を投稿しなかった場合のテストです。一覧が無いことを知らせるコメントを 1 件作成し、その URL を標準出力に出して、step を成功にすることを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ PECOT_REVIEW_TRIGGER_PHRASE: '@my-bot review' }))
    const github = await givenStep('指摘の一覧の無い PR の応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), reviewComments(), POSTED]))

    const outcome = await finish({ ...SUCCEEDED_RUN, since: '2026-11-17T10:00:00Z' })
    await thenStep('一覧が無いことを知らせるコメントを書き、URL を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: `${COMMENT_URL}\n`, stderr: 'created: missing-findings comment on PR acme/demo#11\n' })
      expect(postedBody(github.requests())).toBe([
        '## Review incomplete — 自動レビューが指摘の一覧を投稿せずに終了しました',
        '',
        '- 指摘の一覧: 未投稿',
        '- 対処方法: PR のブランチに commit を push するか、PR に `@my-bot review` とコメントしてください。',
        '',
        '<!-- pecot-review-not-posted run=500 attempt=1 -->',
        '',
      ].join('\n'))
    })
  })

  it('GITHUB_RUN_ID が無く、指摘の一覧も無いと、目印の無いコメントを書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-12')
    await explains('`review-finish` の action の `GITHUB_RUN_ID` のテストです。`GITHUB_RUN_ID` が存在せず、自動レビューが指摘の一覧を投稿しなかった場合に、目印の無いコメントを作成することを確認します。')
    givenStepSync('GITHUB_RUN_ID の無い環境変数を設定する', () => prepare({ GITHUB_RUN_ID: undefined }))
    const github = await givenStep('指摘の一覧の無い PR の応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    const outcome = await finish(SUCCEEDED_RUN)
    await thenStep('目印の無いコメントを書く', () => {
      expect(outcome.code).toBe(0)
      expect(postedBody(github.requests())).toContain('- 指摘の一覧: 未投稿（インラインコメントは不明）')
      expect(postedBody(github.requests())).not.toContain('<!--')
    })
  })

  it('同じ実行が、指摘の一覧が無いことを知らせるコメントを投稿済みだと、書かずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-02')
    await explains('`review-finish` の action の重複防止のテストです。同じ実行・同じ試行を示す `<!-- pecot-review-not-posted … -->` を持つ bot のコメントがある場合に、`skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('投稿済みのコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([{ body: '<!-- pecot-review-not-posted run=500 attempt=1 -->', user: { type: 'Bot' } }])]))

    const outcome = await finish(SUCCEEDED_RUN)
    await thenStep('書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: missing-findings comment on PR acme/demo#11 (this run already posted one)\n' })
      expect(hasPosted(github.requests())).toBe(false)
    })
  })

  it('自動レビューが成功しても、PR が閉じていれば、コメントを読まずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-10')
    await explains('`review-finish` の action の閉じた PR のテストです。自動レビューが成功で終了し、PR が閉じている場合に、PR のコメントを取得せず、`skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    await givenStep('閉じた PR の応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest('closed')]))

    const outcome = await finish(SUCCEEDED_RUN)
    await thenStep('書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: missing-findings comment on PR acme/demo#11 (the PR is closed)\n' })
    })
  })

  it('自動レビューの step が成功で conclusion が空だと、ワークフローの食い違いの理由を添えて、書かずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-19')
    await explains('`review-finish` の action のワークフローファイルの不一致を検出するテストです。自動レビューの step が成功なのに conclusion が空の場合に、ワークフローファイルがデフォルトブランチと異なることを示す理由を添えて、`skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([]))

    const outcome = await finish(ensureInputs('success', 'success', '', 'false'))
    await thenStep('ワークフローの食い違いの理由を添えた skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: stopped-review comment on PR acme/demo#11 (the workflow file differs from the default branch, so the action skipped the review; a review started by a comment does not run on this PR either)\n' })
      expect(github.requests()).toEqual([])
    })
  })

  it('review-conclusion の input が無いと、空と同じに Claude Code が動かなかった run とみなす', async () => {
    await explains('`review-finish` の action の input `review-conclusion` のテストです。input を渡さない場合に、空の値と同じくワークフローの食い違いを理由に添えた `skipped` の行を出し、PR を読まないことを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([]))

    const outcome = await finish({ ...SUCCEEDED_RUN, 'review-conclusion': undefined })
    await thenStep('ワークフローの食い違いの理由を添えた skipped の行を出す', () => {
      expect(outcome.stderr).toContain('(the workflow file differs from the default branch')
      expect(github.requests()).toEqual([])
    })
  })

  it('PR が閉じていると、書かずに skipped の行を出す', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-10')
    await explains('`review-finish` の action の PR の状態のテストです。PR が閉じている場合に、コメントを作成せず `skipped` の行を表示することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest('closed')]))

    const outcome = await finish(CANCELLED_RUN)
    await thenStep('書かずに skipped の行を出す', () => {
      expect(outcome).toEqual({ code: 0, stdout: '', stderr: 'skipped: stopped-review comment on PR acme/demo#11 (the PR is closed)\n' })
      expect(hasPosted(github.requests())).toBe(false)
    })
  })

  it('since より後に F-NN で始まるインラインコメントがあると、指摘の一覧を未投稿、インラインコメントを投稿済みと書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-11')
    await explains('`review-finish` の action の、指摘の一覧の状態の判定のテストです。input の `since` より後に `F-NN` で始まるインラインコメントが存在する場合に、指摘の一覧を「未投稿（インラインコメントは投稿済み）」と記載することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), reviewComments([{ body: '**F-01** [tech] 型が違う', created_at: '2026-11-17T10:05:00Z' }]), POSTED]))

    await finish({ ...CANCELLED_RUN, since: '2026-11-17T10:00:00Z' })
    await thenStep('指摘の一覧を未投稿、インラインコメントを投稿済みと書く', () => {
      expect(postedBody(github.requests())).toContain('- 指摘の一覧: 未投稿（インラインコメントは投稿済み）')
    })
  })

  it('since より後に指摘のインラインコメントが無いと、指摘の一覧を未投稿と書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-11')
    await explains('`review-finish` の action の、指摘の一覧の状態の判定のテストです。input の `since` より後に指摘のインラインコメントが存在しない場合に、指摘の一覧を「未投稿」と記載することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), reviewComments([{ body: '**F-01** [tech] 前の実行', created_at: '2026-11-17T09:00:00Z' }]), POSTED]))

    await finish({ ...CANCELLED_RUN, since: '2026-11-17T10:00:00Z' })
    await thenStep('指摘の一覧を未投稿と書く', () => {
      expect(postedBody(github.requests())).toContain('- 指摘の一覧: 未投稿\n')
    })
  })

  it('since より前に投稿された指摘の一覧だけがあると、指摘の一覧を未投稿と書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-11')
    await explains('`review-finish` の action の、指摘の一覧の状態の判定のテストです。PR に前のレビューの指摘の一覧だけがある場合に、指摘の一覧を「未投稿」と記載することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('前のレビューの一覧の応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([EARLIER_LIST]), reviewComments(), POSTED]))

    await finish({ ...CANCELLED_RUN, since: '2026-11-17T10:00:00Z' })
    await thenStep('指摘の一覧を未投稿と書く', () => {
      expect(postedBody(github.requests())).toContain('- 指摘の一覧: 未投稿\n')
    })
  })

  it('since が空だと、指摘の一覧があっても、指摘の一覧を不明と書く', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-18')
    await explains('`review-finish` の action の、指摘の一覧の状態の判定のテストです。input の `since` が空文字の場合に、指摘の一覧があっても、指摘の一覧を「不明」と記載することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([EARLIER_LIST]), POSTED]))

    const outcome = await finish({ ...CANCELLED_RUN, since: '' })
    await thenStep('指摘の一覧を不明と書く', () => {
      expect(outcome.code).toBe(0)
      expect(postedBody(github.requests())).toContain('- 指摘の一覧: 不明\n')
    })
  })

  it('GITHUB_RUN_ID が無いと、目印を付けず、同じ実行のコメントがあるかを確認しない', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-12')
    await explains('`review-finish` の action の実行 ID のテストです。環境変数 `GITHUB_RUN_ID` が存在しない場合に、停止のコメントが既にあっても、重複判定用のコメントを付けずに投稿することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ GITHUB_RUN_ID: undefined }))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments([{ body: '<!-- pecot-review-stopped run=500 attempt=1 -->', user: { type: 'Bot' } }]), POSTED]))

    await finish(CANCELLED_RUN)
    await thenStep('目印の無いコメントを書く', () => {
      expect(postedBody(github.requests())).not.toContain('pecot-review-stopped')
    })
  })

  it('合言葉の環境変数があると、対処方法にその合言葉を書く', async () => {
    await explains('`review-finish` の action の再起動の案内のテストです。環境変数 `PECOT_REVIEW_TRIGGER_PHRASE` を設定した場合に、次の手順の文にそのトリガーの文言が含まれることを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ PECOT_REVIEW_TRIGGER_PHRASE: '@my-bot review' }))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    await finish(FAILED_RUN)
    await thenStep('対処方法に合言葉を書く', () => {
      expect(postedBody(github.requests())).toContain('PR に `@my-bot review` とコメントしてください。')
    })
  })

  it('ISO 8601 でない since を渡すと、何も読まずに終了コード 1 で終わる', async (context) => {
    await verifies(context, 'PA-REVIEW-FINISH-13')
    await explains('`review-finish` の action の input `since` の検証のテストです。ISO 8601 でない値を渡した場合に、GitHub を呼び出さず、原因を示すエラーを表示して終了コード 1 で step を失敗にすることを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([]))

    const outcome = await finish({ ...FAILED_RUN, since: 'yesterday' })
    await thenStep('終了コード 1 と原因の error の行を返し、GitHub へ要求を送らない', () => {
      expect(outcome).toEqual({ code: 1, stdout: '', stderr: 'error: since is not an ISO 8601 time: yesterday\n' })
      expect(github.requests()).toEqual([])
    })
  })

  it.for([
    { name: 'job-status が無い', inputs: { ...FAILED_RUN, 'job-status': undefined }, field: 'job_status' },
    { name: 'review-outcome が無い', inputs: { ...FAILED_RUN, 'review-outcome': undefined }, field: 'review_outcome' },
    { name: 'review-has-token が無い', inputs: { ...FAILED_RUN, 'review-has-token': undefined }, field: 'review_has_token' },
    { name: 'pr が無い', inputs: { ...FAILED_RUN, pr: undefined }, field: 'pr_ref' },
    { name: '知らない job-status', inputs: { ...FAILED_RUN, 'job-status': 'done' }, field: 'job_status' },
  ])('$name と、何も読まずに終了コード 2 で終わる', async ({ name, inputs, field }, context) => {
    await verifies(context, 'PA-REVIEW-FINISH-13')
    await explains(`\`review-finish\` の action の inputs の検証のテストです。「${name}」のように input が欠けているか値が誤っている場合に、GitHub を呼び出さず、項目 \`${field}\` を示して終了コード 2 で step を失敗にすることを確認します。`)
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([]))

    const outcome = await whenStep('review-finish の action を呼び出す', async () => await runActionCase(main, { token: TOKEN, pr: '11', ...inputs }))
    await thenStep('終了コード 2 と入力の誤りの error の行を返し、GitHub へ要求を送らない', () => {
      expect(outcome.code).toBe(2)
      expect(outcome.stdout).toBe('')
      expect(outcome.stderr).toMatch(/^error: invalid input: /u)
      expect(outcome.stderr).toContain(`→ at ${field}`)
      expect(github.requests()).toEqual([])
    })
  })

  it.for([
    { name: '存在しない', file: (): string => path.join(makeTemporaryDirectory('pecot-review-finish-'), 'missing.json') },
    { name: 'ディレクトリで読み込めない', file: (): string => makeTemporaryDirectory('pecot-review-finish-') },
  ])('実行のファイルが $name と、理由の分からない failed のコメントを書く', async ({ file }) => {
    await explains('`review-finish` の action の実行ファイルが読み込めない場合のテストです。実行ファイルが存在しない場合やディレクトリの場合に、理由が不明な `failed` のコメントを作成することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    const outcome = await finish({ ...FAILED_RUN, 'execution-file': file() })
    await thenStep('理由の分からない failed のコメントを書く', () => {
      expect(outcome.code).toBe(0)
      expect(postedBody(github.requests())).toContain('- 原因: 実行中にエラーが発生しました。')
    })
  })

  it('GITHUB_RUN_ATTEMPT が存在しないと、試行の番号を 1 にする', async () => {
    await explains('`review-finish` の action の試行番号のテストです。環境変数 `GITHUB_RUN_ATTEMPT` が存在しない場合に、重複判定用のコメントの試行番号を 1 にすることを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare({ GITHUB_RUN_ATTEMPT: undefined }))
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), POSTED]))

    await finish(CANCELLED_RUN)
    await thenStep('試行の番号を 1 にした目印を付ける', () => {
      expect(postedBody(github.requests())).toContain('<!-- pecot-review-stopped run=500 attempt=1 -->')
    })
  })

  it('インラインコメントの本文と日時が文字列でなければ、指摘として数えない', async () => {
    await explains('`review-finish` の action の、指摘の一覧の状態の判定のテストです。インラインコメントの本文と日時が文字列でない場合に、指摘として扱わず、指摘の一覧を「未投稿」と記載することを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('PR とコメントの応答を返す GitHub のテストダブルを起動する', async () => await startGithub([pullRequest(), comments(), reviewComments([{ body: 1, created_at: 2 }]), POSTED]))

    await finish({ ...CANCELLED_RUN, since: '2026-11-17T10:00:00Z' })
    await thenStep('指摘の一覧を未投稿と書く', () => {
      expect(postedBody(github.requests())).toContain('- 指摘の一覧: 未投稿\n')
    })
  })

  it.for([
    { name: 'PR の読み取り', rules: [{ match: { method: 'GET', path: PR }, respond: { status: 500, body: { message: 'boom' } }, times: 4 }], line: 'could not read PR acme/demo#11: ' },
    { name: 'コメントの作成', rules: [pullRequest(), comments(), { match: { method: 'POST', path: COMMENTS }, respond: { status: 422, body: { message: 'boom' } }, times: 1 }], line: 'could not create a comment on PR acme/demo#11: ' },
  ])('$name が GitHub の失敗で止まると、PR を示して止まる', async ({ rules, line }) => {
    await explains('`review-finish` の action の GitHub API の失敗のテストです。PR の取得またはコメントの作成が GitHub の失敗で止まった場合に、対象の PR を示すエラーを表示して step を失敗にすることを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    await givenStep('GitHub が失敗を返す GitHub のテストダブルを起動する', async () => await startGithub(rules))

    const outcome = await finish(CANCELLED_RUN)
    await thenStep('PR を示す error の行を出して終了コード 1 で止まる', () => {
      expect(outcome.code).toBe(1)
      expect(outcome.stderr.startsWith(`error: ${line}`)).toBe(true)
    })
  })

  it.for([
    { name: 'PR の読み取り', rules: [{ match: { method: 'GET', path: PR }, respond: { status: 200, text: '' }, times: 1 }] },
    { name: 'コメントの作成', rules: [pullRequest(), comments(), { match: { method: 'POST', path: COMMENTS }, respond: { status: 201, text: '' }, times: 1 }] },
  ])('$name の応答が JSON でないと、error の行を出して終了コード 1 で終わる', async ({ name, rules }) => {
    await explains(`\`review-finish\` の action の GitHub の応答のテストです。${name}の応答が JSON でない場合に、\`error\` の行を出して終了コード 1 で step を失敗にすることを確認します。`)
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    await givenStep('GitHub が失敗を返す GitHub のテストダブルを起動する', async () => await startGithub(rules))

    const outcome = await finish(CANCELLED_RUN)
    await thenStep('終了コード 1 と JSON の解析の error の行を返す', () => {
      expect(outcome).toEqual({ code: 1, stdout: '', stderr: 'error: Unexpected end of JSON input\n' })
    })
  })

  it.for([
    { name: '停止のコメントを投稿する実行', inputs: { ...NOT_STARTED_RUN, since: '2026-11-17T10:00:00Z' }, rules: () => [pullRequest(), permission('write'), comments(), reviewComments(), POSTED] },
    { name: '指摘の一覧が無いことのコメントを投稿する実行', inputs: { ...SUCCEEDED_RUN, since: '2026-11-17T10:00:00Z' }, rules: () => [pullRequest(), comments(), reviewComments(), POSTED] },
  ])('$name のどの要求にレート制限のエラーが返っても、次の要求を送信せずに失敗する', async ({ inputs, rules }) => {
    await explains('`review-finish` のレート制限のテストです。正常な実行が送信する要求の 1 件ずつにレート制限のエラーを返し、どの場合も、後の要求を送信せずに終了コード 1 と再実行の案内を返すことを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const runs = await whenStep('エラーを返す要求を 1 件ずつ変えて、action を呼び出す', async () => await runLimitedAtEach(rules, async (each) => {
      const github = await startGithub(each)
      return { ...await runActionCase(main, { token: TOKEN, pr: '11', ...inputs }), github }
    }))
    await thenStep('どの実行も、エラーの後に要求を送信せず、終了コード 1 と再実行の案内を返す', () => {
      expect(notStopped(runs)).toEqual([])
      expect(runs.length).toBeGreaterThanOrEqual(rules().length)
    })
  })

  it('レート制限のエラーで停止すると、後の step が参照する変数 PECOT_RATE_LIMITED に true を設定する', async () => {
    await explains('レート制限で停止したことを job の後の step に伝える変数のテストです。PR の読み取りにレート制限のエラーが返った場合に、`GITHUB_ENV` のファイルに `PECOT_RATE_LIMITED` と `true` を書くことを確認します。')
    const file = givenStepSync('GITHUB_ENV のファイルと、実行の環境変数を設定する', () => {
      const file = path.join(makeTemporaryDirectory('pecot-review-finish-'), 'github-env')
      writeFileSync(file, '')
      prepare({ GITHUB_ENV: file })
      return file
    })
    await givenStep('PR の読み取りにレート制限のエラーを返す GitHub のテストダブルを起動する', async () => await startGithub([{ match: { method: 'GET', path: PR }, respond: { status: 429, headers: { 'retry-after': '60' }, body: { message: 'rate limited' } }, times: 1 }]))
    const outcome = await finish(CANCELLED_RUN)
    await thenStep('終了コード 1 で、PECOT_RATE_LIMITED に true を設定する', () => {
      expect(outcome.code).toBe(1)
      expect(readFileSync(file, 'utf8')).toMatch(/^PECOT_RATE_LIMITED<<(\S+)\ntrue\n\1\n$/u)
    })
  })

  it.for([
    { name: '投稿が完了していれば、投稿の要求を再送せず', found: [{ body: 'x\n<!-- pecot-review-stopped run=500 attempt=1 -->', html_url: COMMENT_URL, user: { type: 'Bot' } }], rest: [], posts: 1 },
    { name: '投稿が完了していなければ、投稿の要求を 1 回だけ再送し', found: [], rest: [POSTED], posts: 2 },
  ])('コメントの投稿に 502 が返ると、$name 、URL を標準出力に出す', async ({ found, rest, posts }) => {
    await explains('`review-finish` のコメントの投稿の再送のテストです。投稿の要求に 502 が返った場合に、同じ実行の印のあるコメントの有無を読み取り、コメントが重複しないように再送を決めることを確認します。')
    givenStepSync('GitHub Actions の実行の環境変数を設定する', () => prepare())
    const github = await givenStep('1 回目の投稿に 502 を返す GitHub のテストダブルを起動する', async () => await startGithub([
      pullRequest(),
      comments(),
      { match: { method: 'POST', path: COMMENTS }, respond: { status: 502, body: { message: 'Bad Gateway' } }, times: 1 },
      comments(found),
      ...rest,
    ]))
    const outcome = await finish(CANCELLED_RUN)
    await thenStep('終了コード 0 で URL を標準出力に出し、投稿の要求の回数が合う', () => {
      expect({ code: outcome.code, stdout: outcome.stdout }).toEqual({ code: 0, stdout: `${COMMENT_URL}\n` })
      expect(github.requests().filter(request => request.type === 'rest' && request.method === 'POST')).toHaveLength(posts)
    })
  })
})
