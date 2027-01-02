/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { githubOpsRuns, isProjectLinked, isStackRegistered, unexpectedOperations } from '../../src/infra/github-ops-runs.js'
import type { OpsRun, OpsRuns } from '../../src/infra/github-ops-runs.js'
import { githubRequests } from '../../src/infra/github-requests.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { fakeOps, OPS_REPOSITORY, PUSHED_SHA } from '../_helpers/fake-ops.js'
import type { FakeOps, OpsFault } from '../_helpers/fake-ops.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

const SERVER_ERROR = 'GitHub API error: 502'
const FIELD_CHANGES = { project: 7, changes: [{ action: 'create', name: 'cuj-size', options: [{ name: 'S' }] }] }

interface Opened {
  readonly ops: FakeOps
  readonly runs: OpsRuns
  readonly attached: readonly string[]
}

function openRuns(faults: Readonly<Record<string, readonly OpsFault[]>>, limit?: number): Opened {
  const ops = fakeOps(new Map(Object.entries(faults)))
  const attached: string[] = []
  let time = 0
  const runs = githubOpsRuns({
    github: githubRequests({ run: ops.run }),
    repository: OPS_REPOSITORY,
    requestId: 'cuj-1',
    since: 0,
    attach: (text) => {
      attached.push(text)
    },
    boardFields: () => Promise.resolve(ops.fields()),
    describeFailure: () => '',
    sleep: (milliseconds) => {
      time += milliseconds
      return Promise.resolve()
    },
    now: () => time,
    ...limit !== undefined && { limit },
  })
  return { ops, runs, attached }
}

async function finishedAfter(opened: Opened, operations: readonly (readonly [string, Readonly<Record<string, unknown>>])[]): Promise<readonly OpsRun[]> {
  for (const [name, parameters] of operations) opened.runs.start(name, parameters, 'main')
  return opened.runs.finish()
}

async function rejectedMessage(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  return ''
}

describe('githubOpsRuns', () => {
  it.each([
    { case: 'GraphQL の処理の失敗', message: 'Something went wrong while executing your query on 2026-12-31T16:09:38Z.' },
    { case: 'GraphQL の要求への 502', message: 'Server error \'502 Bad Gateway\' for url \'https://api.github.com/graphql\'' },
    { case: '応答の時間切れ', message: 'timed out' },
    { case: '接続の拒否', message: '[Errno 111] Connection refused' },
    { case: '接続の切断', message: 'other side closed' },
    { case: 'gh の 502', message: 'gh pr edit failed (exit 1): HTTP 502: Bad Gateway (https://api.github.com/graphql)' },
  ])('$case で操作が失敗すると、同じ操作を再実行する', async ({ message }) => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。GitHub の一時的なエラーで失敗した操作を、もう一度実行することを確認します。')
    const opened = givenStepSync('1 回目に一時的なエラーで失敗する操作がある', () => openRuns({ 'project-link': [{ when: 'before', message }] }))
    const finished = await whenStep('操作を起動し、完了を待つ', () => finishedAfter(opened, [['project-link', { project: 7 }]]))
    thenStepSync('2 回実行し、2 回目の結果を返す', () => {
      expect(opened.ops.count('project-link')).toBe(2)
      expect(unexpectedOperations(finished, true)).toEqual([])
    })
  })

  it.each<{ readonly case: string, readonly fault: OpsFault }>([
    { case: '同じ名前がある', fault: { when: 'before', message: 'field already exists on the board: cuj-size', kind: 'already-exists' } },
    { case: '権限の不足', fault: { when: 'before', message: 'GitHub API error: 403: Resource not accessible by integration' } },
    { case: '種類が github-api でない、5xx を含む', fault: { when: 'before', message: SERVER_ERROR, kind: 'invalid-input' } },
  ])('$case エラーで操作が失敗すると、再実行せずに失敗を返す', async ({ fault }) => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。一時的でないエラーで失敗した操作を、再実行しないことを確認します。')
    const opened = givenStepSync('一時的でないエラーで失敗する操作がある', () => openRuns({ 'project-fields': [fault] }))
    const finished = await whenStep('操作を起動し、完了を待つ', () => finishedAfter(opened, [['project-fields', FIELD_CHANGES]]))
    thenStepSync('1 回だけ実行し、失敗の結果を返す', () => {
      expect(opened.ops.count('project-fields')).toBe(1)
      expect(unexpectedOperations(finished, true)).toHaveLength(1)
      expect(unexpectedOperations(finished, false)).toEqual([])
      expect(opened.attached).toEqual([])
    })
  })

  it.each([
    { operation: 'stack-register', parameters: { pr: 2, parent_pr: 1 } },
    { operation: 'project-link', parameters: { project: 7 } },
    { operation: 'project-fields', parameters: FIELD_CHANGES },
    { operation: 'markdown-render', parameters: { branch: 'pecot-render/1' } },
    { operation: 'pr-attach', parameters: { pr: 2, branch: 'pecot-attach/1' } },
  ])('$operation が書き込みの完了の後に 502 で失敗しても、再実行して成功する', async ({ operation, parameters }) => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。書き込みが完了した操作を再実行する前に、もう一度実行できる状態に戻すことを確認します。')
    const opened = givenStepSync('書き込みの完了の後に 502 で失敗する操作がある', () => openRuns({ [operation]: [{ when: 'after', message: SERVER_ERROR }] }))
    const finished = await whenStep('操作を起動し、完了を待つ', () => finishedAfter(opened, [[operation, parameters]]))
    thenStepSync('2 回実行し、成功の結果を返す', () => {
      expect(opened.ops.count(operation)).toBe(2)
      expect(unexpectedOperations(finished, true)).toEqual([])
      expect(finished.map(run => run.isRerun)).toEqual([true])
    })
  })

  it('画像の添付が書き込みの前に失敗しても、削除された一時ブランチを作成し直して再実行する', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。失敗した添付が削除した一時ブランチを、起動の前と同じ commit で作成することを確認します。')
    const opened = givenStepSync('書き込みの前に 502 で失敗する添付がある', () => openRuns({ 'pr-attach': [{ when: 'before', message: SERVER_ERROR }] }))
    const finished = await whenStep('添付を起動し、完了を待つ', () => finishedAfter(opened, [['pr-attach', { pr: 2, branch: 'pecot-attach/1' }]]))
    thenStepSync('再実行が成功する', () => {
      expect(unexpectedOperations(finished, true)).toEqual([])
      expect(opened.ops.branch('pecot-attach/1')).toBeUndefined()
    })
  })

  it('欄の作成が書き込みの前に失敗すると、もう一度、欄を作成する', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。欄がボードに無いときは、選択肢の設定に変更せず、同じ入力で再実行することを確認します。')
    const opened = givenStepSync('書き込みの前に 502 で失敗する欄の作成がある', () => openRuns({ 'project-fields': [{ when: 'before', message: SERVER_ERROR }] }))
    const finished = await whenStep('欄の作成を起動し、完了を待つ', () => finishedAfter(opened, [['project-fields', FIELD_CHANGES]]))
    thenStepSync('再実行が成功し、ボードに欄がある', () => {
      expect(unexpectedOperations(finished, true)).toEqual([])
      expect(opened.ops.fields()).toEqual(['Status', 'cuj-size'])
    })
  })

  it('一時ブランチが無い操作は、再実行の前にブランチを作成しない', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。起動の前からブランチが無い場合に、存在しない commit でブランチを作成しないことを確認します。')
    const opened = givenStepSync('ブランチの無い、502 で失敗する操作がある', () => openRuns({ 'markdown-render': [{ when: 'before', message: SERVER_ERROR }], 'pr-attach': [{ when: 'before', message: SERVER_ERROR }] }))
    const finished = await whenStep('操作を起動し、完了を待つ', () => finishedAfter(opened, [['markdown-render', { branch: 'pecot-render/9' }], ['pr-attach', { pr: 2, branch: 'pecot-attach/9' }]]))
    thenStepSync('ブランチが無いエラーを返す', () => {
      expect(finished.map(run => run.result['error'])).toEqual([{ kind: 'github-not-found', message: 'branch not found: pecot-render/9' }, { kind: 'github-not-found', message: 'branch not found: pecot-attach/9' }])
    })
  })

  it('診断が名前の一覧を 502 で読み取れないと、成功の結果でも再実行する', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。診断のログにある一時的なエラーを読み、名前の一覧を取得できるまで再実行することを確認します。')
    const opened = givenStepSync('名前の一覧を 502 で読み取れない診断がある', () => openRuns({ 'workflow-doctor': [{ when: 'names', message: SERVER_ERROR }] }))
    const finished = await whenStep('診断を起動し、完了を待つ', () => finishedAfter(opened, [['workflow-doctor', {}]]))
    thenStepSync('2 回実行し、名前の一覧のある結果を返す', () => {
      expect(opened.ops.count('workflow-doctor')).toBe(2)
      expect(finished[0]?.result['result']).toMatchObject({ secrets: { complete: true } })
    })
  })

  it('診断が名前の一覧を権限の不足で読み取れないと、再実行しない', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。権限の不足で名前の一覧が無い診断の結果を、再実行せずに返すことを確認します。')
    const opened = givenStepSync('名前の一覧を 403 で読み取れない診断がある', () => openRuns({ 'workflow-doctor': [{ when: 'names', message: 'GitHub API error: 403' }] }))
    const finished = await whenStep('診断を起動し、完了を待つ', () => finishedAfter(opened, [['workflow-doctor', {}]]))
    thenStepSync('1 回だけ実行し、名前の一覧の無い結果を返す', () => {
      expect(opened.ops.count('workflow-doctor')).toBe(1)
      expect(finished[0]?.result['result']).toMatchObject({ secrets: { complete: false } })
    })
  })

  it('3 件の操作のうち 1 件目だけを再実行しても、結果を起動の順に返す', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。再実行で後から開始した操作の結果も、最初の起動の位置に並べることを確認します。')
    const opened = givenStepSync('1 件目だけが 502 で失敗する 3 件の操作がある', () => openRuns({ 'project-link': [{ when: 'before', message: SERVER_ERROR }] }))
    const finished = await whenStep('3 件を起動し、完了を待つ', () => finishedAfter(opened, [['project-link', { project: 7 }], ['repo-settings', {}], ['stack-register', { pr: 2, parent_pr: 1 }]]))
    thenStepSync('起動の順の 3 件を返す', () => {
      expect(finished.map(run => run.run.displayTitle)).toEqual(['pecot github-ops project-link cuj-1-1-1', 'pecot github-ops repo-settings cuj-1-2', 'pecot github-ops stack-register cuj-1-3'])
      expect(finished.map(run => run.isRerun)).toEqual([true, false, false])
    })
  })

  it('完了を待った後に操作を起動すると、完了した操作を繰り返さずに、すべての結果を返す', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。待機を 2 回に分けても、完了した操作の結果を保持することを確認します。')
    const opened = givenStepSync('成功する操作がある', () => openRuns({}))
    const finished = await whenStep('操作を 1 件ずつ起動し、それぞれの完了を待つ', async () => {
      await finishedAfter(opened, [['repo-settings', {}]])
      return finishedAfter(opened, [['project-link', { project: 7 }]])
    })
    thenStepSync('2 件の結果を返し、どちらも 1 回だけ実行する', () => {
      expect(finished).toHaveLength(2)
      expect([opened.ops.count('repo-settings'), opened.ops.count('project-link')]).toEqual([1, 1])
    })
  })

  it('再実行した操作が完了しないと、最初の起動から上限の時間で失敗する', async () => {
    await explains('pecot-github-ops.yml の操作を起動して待つ関数のテストです。待機の上限を、再実行を含む全体に適用することを確認します。')
    const opened = givenStepSync('1 回目は 502 で失敗し、2 回目は完了しない操作がある', () => openRuns({ 'project-link': [{ when: 'before', message: SERVER_ERROR }, { when: 'running', message: '' }] }, 60_000))
    const message = await whenStep('操作を起動し、完了を待つ', () => rejectedMessage(() => finishedAfter(opened, [['project-link', { project: 7 }]])))
    thenStepSync('完了していない実行を示して失敗する', () => {
      expect(message).toContain('1 分のうちに終わりません')
      expect(message).toContain('cuj-1-1-1')
    })
  })
})

describe('isStackRegistered', () => {
  it.each([
    { change: 'created', isRerun: false, expected: true },
    { change: 'added', isRerun: false, expected: true },
    { change: 'unchanged', isRerun: true, expected: true },
    { change: 'unchanged', isRerun: false, expected: false },
  ])('結果が $change 、再実行が $isRerun のとき、$expected を返す', async ({ change, isRerun, expected }) => {
    await explains('スタックに登録されたかを判定する関数のテストです。再実行した登録だけは、登録済みの結果も正しいと判定することを確認します。')
    const result = givenStepSync('登録の結果がある', () => ({ ok: true, result: { change } }))
    const isRegistered = await whenStep('isStackRegistered を呼び出す', () => isStackRegistered({ result, isRerun }))
    thenStepSync('判定を返す', () => {
      expect(isRegistered).toBe(expected)
    })
  })
})

describe('isProjectLinked', () => {
  it.each([
    { status: 'linked', isRerun: false, expected: true },
    { status: 'already_linked', isRerun: true, expected: true },
    { status: 'already_linked', isRerun: false, expected: false },
  ])('結果が $status 、再実行が $isRerun のとき、$expected と判定する', async ({ status, isRerun, expected }) => {
    await explains('ボードがリポジトリに紐づけられたかを判定する関数のテストです。再実行した操作だけは、紐づけ済みの結果も正しいと判定することを確認します。')
    const result = givenStepSync('紐づけの結果がある', () => ({ ok: true, result: { status } }))
    const isLinked = await whenStep('isProjectLinked を呼び出す', () => isProjectLinked({ result, isRerun }))
    thenStepSync('判定を返す', () => {
      expect(isLinked).toBe(expected)
    })
  })
})

describe('fakeOps', () => {
  it('操作の前は、一時ブランチの先頭が push した commit になる', async () => {
    await explains('pecot-github-ops.yml のテストダブルのテストです。再実行の前後を比べる元になる、最初の状態を確認します。')
    const ops = givenStepSync('テストダブルがある', () => fakeOps())
    const head = await whenStep('一時ブランチの先頭を読む', () => ops.branch('pecot-render/1'))
    thenStepSync('push した commit を返す', () => {
      expect(head).toBe(PUSHED_SHA)
    })
  })
})
