/**
@module-tag component-integration
*/
// pecot-github-ops.yml の operation の起動と結果の読み取りを、GitHub のテストダブルのサーバで確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest'

import { CancelledError } from '@pecot/workflow-core/domain/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { API_PLACEHOLDER, startFakeGithub } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { useFakeDelay } from '../../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'
import { ignoredDiagnostics } from '../../../../../../libs/workflow-core/tests/_helpers/recording-diagnostics.js'
import { replayAsync, settledOf } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, thenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { parseOpsResult, runOpsOperation } from '../github-ops-run.js'

testFeature('PW-MCP-PR_ATTACHMENT_CREATE')

vi.mock('node:timers/promises', async () => await import('../../../../../../libs/workflow-core/tests/_helpers/fake-delay.js'))

useIsolatedEnvironment()
useFakeDelay()

const REPOSITORY = { owner: 'acme', repository: 'app' }
const BASE = '/repos/acme/app'
const DISPATCHES = `${BASE}/actions/workflows/pecot-github-ops.yml/dispatches`
const RUN_URL = 'https://github.com/acme/app/actions/runs/5'
const RUNS = `${BASE}/actions/workflows/pecot-github-ops.yml/runs`
const GHES = 'ghes.example.com'
const DISPATCH: Parameters<typeof runOpsOperation>[2] = { operation: 'markdown-render', requestId: 'abc12345', params: { branch: 'pecot-render/abc12345' } }
const FAST = { pollMilliseconds: 10, startMilliseconds: 50, limitMilliseconds: 400 }
// 起動し直す時間を過ぎず、上限にも達しない
const PATIENT = { pollMilliseconds: 10, startMilliseconds: 5000, limitMilliseconds: 10_000 }
// すぐに起動し直し、上限には達しない
const IMPATIENT = { pollMilliseconds: 10, startMilliseconds: 25, limitMilliseconds: 10_000 }

function rule(method: string, path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method, path: path_ }, respond: typeof body === 'string' ? { status, text: body } : { status, body }, times: 100 }
}

function run(status: string): Record<string, unknown> {
  return { id: 5, name: 'pecot github-ops markdown-render abc12345', status, html_url: RUN_URL }
}

function runUrl(id: number): string {
  return `https://github.com/acme/app/actions/runs/${String(id)}`
}

// 起動の応答で、実行の ID を返す。版が 2026-03-10 でない起動には応答しない
function dispatched(id: number): ResponseRule {
  return { match: { method: 'POST', path: DISPATCHES, apiVersion: '2026-03-10' }, respond: { status: 200, body: { workflow_run_id: id, html_url: runUrl(id) } }, times: 1 }
}

function readings(id: number, status: string, jobs: readonly unknown[], times = 100): readonly ResponseRule[] {
  const base = `${BASE}/actions/runs/${String(id)}`
  return [
    { ...rule('GET', base, 200, { id, name: 'pecot github-ops', status, html_url: runUrl(id) }), times },
    { ...rule('GET', `${base}/jobs`, 200, { total_count: jobs.length, jobs }), times },
  ]
}

function isLate(): boolean {
  return opened.some(github => dispatchCount(github) >= 2)
}

// ID が 5 の実行。2 回目の起動までは job の無い queued、その後は完了した実行を返す
function finishedAfterSecondDispatch(jobs: readonly unknown[]): readonly ResponseRule[] {
  const base = `${BASE}/actions/runs/5`
  return [
    { match: { method: 'GET', path: base }, respond: { status: 200, get body() { return { id: 5, status: isLate() ? 'completed' : 'queued', html_url: runUrl(5) } } }, times: 100 },
    { match: { method: 'GET', path: `${base}/jobs` }, respond: { status: 200, get body() { return { jobs: isLate() ? jobs : [] } } }, times: 100 },
  ]
}

function dispatchCount(github: FakeGithub): number {
  return github.requests().filter(request => request.type === 'rest' && request.method === 'POST').length
}

// 起動を受け、1 回目の読み取りは実行中、次の読み取りで完了した実行を返し、job のログに結果の行を出す
function finishedRun(resultLine: string): readonly ResponseRule[] {
  return [
    rule('GET', BASE, 200, { default_branch: 'trunk' }),
    dispatched(5),
    { ...rule('GET', `${BASE}/actions/runs/5`, 200, run('in_progress')), times: 1 },
    rule('GET', `${BASE}/actions/runs/5`, 200, run('completed')),
    rule('GET', `${BASE}/actions/runs/5/jobs`, 200, { jobs: [{ id: 8, conclusion: 'skipped' }, { id: 9, conclusion: 'success' }] }),
    rule('GET', `${BASE}/actions/jobs/9/logs`, 200, `2026-01-01T00:00:00Z setup\n2026-01-01T00:00:01Z ${resultLine}\n`),
  ]
}

const opened: FakeGithub[] = []

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (github) => {
    await github.close()
  }))
})

async function clientFor(rules: readonly ResponseRule[], host = 'github.com'): Promise<{ readonly github: FakeGithub, readonly client: GitHubClient }> {
  const github = await startFakeGithub(rules)
  opened.push(github)
  setEnvironment({ PECOT_GITHUB_API_URL: github.url })
  return { github, client: new GitHubClient({ token: 'gho_faketoken', diagnostics: ignoredDiagnostics, host }) }
}

describe('runOpsOperation', () => {
  it('実行が完了して ok が true の結果を出すと、既定のブランチで起動した実行の結果と URL を返す', async () => {
    await explains('operation の起動から結果の読み取りまでのテストです。既定のブランチで起動し、実行の完了を待って、スキップされなかった job のログから結果を読むことを確認します。')
    const { github, client } = await givenStep('実行が完了し、job のログに ok が true の結果がある', async () => await clientFor(finishedRun('PECOT_RESULT {"ok":true,"result":{"sha":"abc"}}')))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('結果と実行の URL を返し、起動の要求に operation・request_id・params が入る', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
      const dispatched = github.requests().find(request => request.type === 'rest' && request.method === 'POST')
      expect(dispatched).toMatchObject({ body: { ref: 'trunk', inputs: { operation: 'markdown-render', request_id: 'abc12345', params: '{"branch":"pecot-render/abc12345"}' } } })
    })
  })

  it('実行が ok が false の結果を出すと、失敗の種類と文を含む operation-failed を返す', async () => {
    await explains('operation が失敗した場合のテストです。job のログの結果が `ok: false` の場合に、`error` の種類と文を含む `operation-failed` を返すことを確認します。')
    const { client } = await givenStep('実行が完了し、job のログに ok が false の結果がある', async () => await clientFor(finishedRun('PECOT_RESULT {"ok":false,"error":{"kind":"github-auth","message":"bad token"}}')))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('operation-failed を返す', () => {
      expect(outcome).toMatchObject({ kind: 'stopped', code: 'operation-failed', message: `github-auth: bad token (${RUN_URL})` })
    })
  })

  it.for([
    { name: '起動が 404 になる', rules: [rule('POST', DISPATCHES, 404, { message: 'Not Found' })], code: 'workflow-missing' },
    { name: '起動が 422 になる', rules: [rule('POST', DISPATCHES, 422, { message: 'Unexpected inputs' })], code: 'operation-unknown' },
    { name: '起動の応答に実行の ID が無い', rules: [rule('POST', DISPATCHES, 200, {})], code: 'run-not-found' },
    { name: '実行が上限までに完了しない', rules: [dispatched(5), rule('GET', `${BASE}/actions/runs/5`, 200, run('in_progress'))], code: 'timeout' },
  ])('$name と、$code で止まる', async ({ name, rules, code }) => {
    await explains(`operation を完了まで進められない場合のテストです。条件が「${name}」の場合に、\`${code}\` で止まることを確認します。`)
    const { client } = await givenStep(name, async () => await clientFor([rule('GET', BASE, 200, { default_branch: 'main' }), ...rules]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('止まった理由を返す', () => {
      expect(outcome).toMatchObject({ kind: 'stopped', code })
    })
  })
})

describe('runOpsOperation の実行の探し方と結果の読み方', () => {
  it('1 つ目の job のログを読めないと、次の job のログから結果を読む', async () => {
    await explains('結果の探し方のテストです。1 つ目の job のログが 404 の場合に、次の job のログの結果を返すことを確認します。既定のブランチを読めないときは、`main` で起動します。')
    const { github, client } = await givenStep('1 つ目の job のログが 404 になる', async () => await clientFor([
      rule('GET', BASE, 200, {}),
      dispatched(5),
      rule('GET', `${BASE}/actions/runs/5`, 200, run('completed')),
      rule('GET', `${BASE}/actions/runs/5/jobs`, 200, { jobs: [{ id: 8, conclusion: 'failure' }, { id: 9, conclusion: 'success' }] }),
      rule('GET', `${BASE}/actions/jobs/8/logs`, 404, { message: 'Not Found' }),
      rule('GET', `${BASE}/actions/jobs/9/logs`, 200, 'PECOT_RESULT {"ok":true,"result":{"sha":"abc"}}\n'),
    ]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('2 つ目の job の結果を返し、main で起動している', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
      expect(github.requests().find(request => request.type === 'rest' && request.method === 'POST')).toMatchObject({ body: { ref: 'main' } })
    })
  })

  it('job のログが署名付きの URL への 302 で返ると、Location の URL から結果を読む', async () => {
    await explains('job のログのリダイレクトのテストです。ログの要求が 302 と `Location` を返す場合に、その URL を読み、`PECOT_RESULT` の結果を返すことを確認します。')
    const { client } = await givenStep('job のログの要求が、302 で別の URL を指す', async () => await clientFor([
      ...finishedRun('').slice(0, 5),
      { match: { method: 'GET', path: `${BASE}/actions/jobs/9/logs` }, respond: { status: 302, body: {}, headers: { location: `${API_PLACEHOLDER}/signed/9` } }, times: 100 },
      rule('GET', '/signed/9', 200, 'PECOT_RESULT {"ok":true,"result":{"sha":"abc"}}\n'),
    ]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('Location の先のログの結果を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
    })
  })

  it.for([
    { name: 'どの job のログにも結果の行が無い', log: 'setup\n', code: 'result-missing', message: /without a PECOT_RESULT line/u },
    { name: '結果の行が JSON のオブジェクトでない', log: 'PECOT_RESULT 1\n', code: 'result-missing', message: /without a PECOT_RESULT line/u },
    { name: '失敗の結果に種類と文が無い', log: 'PECOT_RESULT {"ok":false}\n', code: 'operation-failed', message: /^other: the operation failed/u },
  ])('$name と、$code で止まる', async ({ name, log, code, message }) => {
    await explains(`完了した実行の結果を読めない場合のテストです。条件が「${name}」の場合に、\`${code}\` で止まり、理由の文を返すことを確認します。`)
    const { client } = await givenStep('実行が完了し、job のログが条件どおりになっている', async () => await clientFor([...finishedRun('').slice(0, 5), rule('GET', `${BASE}/actions/jobs/9/logs`, 200, log)]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('止まった理由を返す', () => {
      expect(outcome).toMatchObject({ kind: 'stopped', code })
      expect(outcome.kind === 'stopped' ? outcome.message : '').toMatch(message)
    })
  })

  it('起動が 500 になると、GitHub の API の失敗を投げる', async () => {
    await explains('起動の失敗のテストです。起動の要求が 500 で失敗した場合は、GitHub の API の失敗を投げることを確認します。')
    const { client } = await givenStep('起動の要求が 500 になる', async () => await clientFor([rule('GET', BASE, 200, { default_branch: 'main' }), rule('POST', DISPATCHES, 500, { message: 'Server Error' })]))
    const running = await whenStep('markdown-render を起動する', async () => await settledOf(async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST)))
    await thenStep('失敗を投げる', async () => {
      await expect(replayAsync(running)).rejects.toThrow(/500|Server Error/u)
    })
  })

  it.for([
    { name: '待ち始める前に取り消されている', delay: 0 },
    { name: '待っている間に取り消される', delay: 30 },
  ])('$name と、実行の完了を待たずに取り消しの失敗を投げる', async ({ name, delay }) => {
    await explains(`待ちの取り消しのテストです。条件が「${name}」の場合に、上限まで待たずに取り消しの失敗を投げることを確認します。`)
    const { client } = await givenStep('実行が完了しないままになっている', async () => await clientFor([
      rule('GET', BASE, 200, { default_branch: 'main' }),
      dispatched(5),
      ...readings(5, 'queued', []),
    ]))
    const running = await whenStep('取り消しの合図を渡して、markdown-render を起動する', async () => {
      const controller = new AbortController()
      if (delay === 0) controller.abort()
      else setTimeout(() => {
        controller.abort()
      }, delay)
      return await settledOf(async () => await runOpsOperation(client, REPOSITORY, DISPATCH, { pollMilliseconds: 5000, startMilliseconds: 60_000, limitMilliseconds: 60_000 }, controller.signal))
    })
    await thenStep('取り消しの失敗を投げる', async () => {
      await expect(replayAsync(running)).rejects.toThrow(CancelledError)
    })
  })
})

describe('runOpsOperation の起動のし直し', () => {
  const DEFAULT_BRANCH = rule('GET', BASE, 200, { default_branch: 'main' })
  const JOB = { id: 9, status: 'completed', conclusion: 'success' }
  const SUCCESS = 'PECOT_RESULT {"ok":true,"result":{"sha":"abc"}}\n'
  const FAILURE = 'PECOT_RESULT {"ok":false,"error":{"kind":"not-found","message":"branch not found"}}\n'

  it('実行の一覧が空でも、起動の応答の ID の実行から結果を返す', async () => {
    await explains('実行の特定のテストです。実行の一覧に起動した実行が現れない場合に、起動の応答の ID で実行を読み取り、結果を返すことを確認します。')
    const { client } = await givenStep('実行の一覧が空で、起動の応答の ID の実行が成功している', async () => await clientFor([DEFAULT_BRANCH, dispatched(5), rule('GET', RUNS, 200, { workflow_runs: [] }), ...readings(5, 'completed', [JOB]), rule('GET', `${BASE}/actions/jobs/9/logs`, 200, SUCCESS)]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, PATIENT))
    thenStepSync('結果と実行の URL を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
    })
  })

  it('起動の直後の読み取りが 404 になっても、読み直して結果を返す', async () => {
    await explains('起動の直後の読み取りのテストです。実行の読み取りが 1 回目だけ 404 の場合に、起動し直さずに読み直し、結果を返すことを確認します。')
    const { github, client } = await givenStep('実行の読み取りが 1 回目だけ 404 になる', async () => await clientFor([DEFAULT_BRANCH, dispatched(5), { ...rule('GET', `${BASE}/actions/runs/5`, 404, { message: 'Not Found' }), times: 1 }, ...readings(5, 'completed', [JOB]), rule('GET', `${BASE}/actions/jobs/9/logs`, 200, SUCCESS)]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, PATIENT))
    thenStepSync('1 回だけ起動し、結果を返す', () => {
      expect(outcome).toMatchObject({ kind: 'ok', runUrl: RUN_URL })
      expect(dispatchCount(github)).toBe(1)
    })
  })

  it('job のある queued の実行が開始を待つ時間を過ぎても、起動し直さずに上限まで待つ', async () => {
    await explains('runner を待つ実行のテストです。`queued` の実行に job がある場合に、もう一度起動せず、上限の時間で `timeout` を返すことを確認します。')
    const { github, client } = await givenStep('実行が queued のままで、runner を待つ job がある', async () => await clientFor([DEFAULT_BRANCH, dispatched(5), ...readings(5, 'queued', [{ id: 9, status: 'queued' }])]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('1 回だけ起動し、timeout を返す', () => {
      expect(outcome).toMatchObject({ kind: 'stopped', code: 'timeout', runUrl: RUN_URL })
      expect(dispatchCount(github)).toBe(1)
    })
  })

  it('2 回目の起動の後に 1 回目の実行が成功すると、1 回目の実行の結果を返す', async () => {
    await explains('遅れて開始された実行のテストです。2 回目の起動の後に、1 回目の実行が成功し、2 回目の実行が開始されない場合に、1 回目の実行の結果を返すことを確認します。')
    const { github, client } = await givenStep('2 回目の起動の後に、1 回目の実行だけが成功する', async () => await clientFor([DEFAULT_BRANCH, dispatched(5), dispatched(6), ...finishedAfterSecondDispatch([JOB]), ...readings(6, 'queued', []), rule('GET', `${BASE}/actions/jobs/9/logs`, 200, SUCCESS)]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, IMPATIENT))
    thenStepSync('2 回起動し、1 回目の実行の URL を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
      expect(dispatchCount(github)).toBe(2)
    })
  })

  it('開始された 2 つの実行の 1 つが失敗しても、もう 1 つの実行の成功の結果を返す', async () => {
    await explains('2 つの実行が開始された場合のテストです。一時ブランチを先に削除された実行が失敗しても、もう 1 つの実行の完了を待ち、その成功の結果を返すことを確認します。')
    const { client } = await givenStep('2 回目の起動の後に、1 回目の実行が失敗し、2 回目の実行が遅れて成功する', async () => await clientFor([
      DEFAULT_BRANCH, dispatched(5), dispatched(6),
      ...finishedAfterSecondDispatch([{ id: 8, conclusion: 'failure' }]), rule('GET', `${BASE}/actions/jobs/8/logs`, 200, FAILURE),
      ...readings(6, 'in_progress', [JOB], 10), ...readings(6, 'completed', [JOB]), rule('GET', `${BASE}/actions/jobs/9/logs`, 200, SUCCESS),
    ]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, IMPATIENT))
    thenStepSync('2 回目の実行の結果と URL を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: runUrl(6) })
    })
  })

  it('3 回の実行がどれも開始されないと、3 件の URL を含む run-not-started で止まる', async () => {
    await explains('どの実行も開始されない場合のテストです。3 回起動しても job が作成されない場合に、4 回目を起動せず、3 件の実行の URL を含む `run-not-started` を返すことを確認します。')
    const { github, client } = await givenStep('3 回の実行が、どれも job の無い queued のままになっている', async () => await clientFor([DEFAULT_BRANCH, ...[5, 6, 7].flatMap(id => [dispatched(id), ...readings(id, 'queued', [])])]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, IMPATIENT))
    thenStepSync('3 回起動し、3 件の URL を含む理由を返す', () => {
      expect(outcome).toMatchObject({ kind: 'stopped', code: 'run-not-started' })
      expect(outcome.kind === 'stopped' ? [5, 6, 7].filter(id => outcome.message.includes(runUrl(id))) : []).toEqual([5, 6, 7])
      expect(dispatchCount(github)).toBe(3)
    })
  })
})

describe('runOpsOperation の起動の再送', () => {
  const JOBS = [{ id: 9, status: 'completed', conclusion: 'success' }]
  const SENT_AT = '2026-12-31T00:00:00Z'
  const DESCRIBED: ResponseRule = { match: { method: 'GET', path: BASE }, respond: { status: 200, body: { default_branch: 'main' }, headers: { date: new Date(SENT_AT).toUTCString() } }, times: 100 }
  const FAILED: ResponseRule = { ...rule('POST', DISPATCHES, 502, { message: 'Bad Gateway' }), times: 1 }
  const SUCCESS = rule('GET', `${BASE}/actions/jobs/9/logs`, 200, 'PECOT_RESULT {"ok":true,"result":{"sha":"abc"}}\n')
  const NAME = 'pecot github-ops markdown-render abc12345'

  function listed(runs: readonly unknown[], times = 100): ResponseRule {
    return { ...rule('GET', RUNS, 200, { workflow_runs: runs }), times }
  }

  function created(id: number, name: string, createdAt = SENT_AT): Record<string, unknown> {
    return { id, name, display_title: name, status: 'queued', created_at: createdAt, html_url: runUrl(id) }
  }

  function completed(id: number, name: string): readonly ResponseRule[] {
    const base = `${BASE}/actions/runs/${String(id)}`
    return [rule('GET', base, 200, { ...created(id, name), status: 'completed' }), rule('GET', `${base}/jobs`, 200, { jobs: JOBS })]
  }

  it.for([
    { name: '同じ request_id の名前の実行がある', lists: [listed([created(5, NAME)])] },
    { name: '起動の要求の後に作成された、名前が pecot github-ops だけの実行がある', lists: [listed([created(5, 'pecot github-ops'), created(4, 'pecot github-ops', '2026-12-30T23:59:59Z')])] },
    { name: '2 回目の一覧に、起動した実行が現れる', lists: [listed([], 1), listed([created(5, NAME)])] },
  ])('起動が 502 になり、$name と、再送せずにその実行の結果を返す', async ({ name, lists }) => {
    await explains(`起動の完了の後の一時的なエラーのテストです。条件が「${name}」の場合に、起動の要求を再送せず、見つけた実行の結果を返すことを確認します。`)
    const { github, client } = await givenStep(name, async () => await clientFor([DESCRIBED, FAILED, ...lists, ...completed(5, NAME), SUCCESS]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, IMPATIENT))
    thenStepSync('1 回だけ起動し、結果を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
      expect(dispatchCount(github)).toBe(1)
    })
  })

  it('起動が 502 になり、一覧に 2 回とも実行が無いと、起動を再送する', async () => {
    await explains('起動が完了していない一時的なエラーのテストです。実行の一覧を 2 回読み取っても実行が無い場合に、起動の要求を再送し、結果を返すことを確認します。')
    const { github, client } = await givenStep('1 回目の起動が 502 になり、実行が作成されない', async () => await clientFor([DESCRIBED, FAILED, dispatched(5), listed([created(4, 'pecot github-ops', '2026-12-30T23:59:59Z')]), ...completed(5, NAME), SUCCESS]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, IMPATIENT))
    thenStepSync('一覧を 2 回読み取った後に 2 回目の起動を送信し、結果を返す', () => {
      const requests = github.requests().filter(request => request.type === 'rest').map(request => `${request.method} ${request.path}`)
      expect(outcome).toMatchObject({ kind: 'ok', runUrl: RUN_URL })
      expect(requests.slice(1, 5)).toEqual([`POST ${DISPATCHES}`, `GET ${RUNS}`, `GET ${RUNS}`, `POST ${DISPATCHES}`])
    })
  })

  it('見つけた実行が別の起動の実行だと、その結果を使用せずに起動し直す', async () => {
    await explains('別の起動が同時に作成した実行のテストです。開始していない実行は名前で区別できないので、開始した後の名前が異なる場合に、起動し直すことを確認します。')
    const { github, client } = await givenStep('一覧の実行が、開始した後に別の request_id の名前になる', async () => await clientFor([DESCRIBED, FAILED, dispatched(5), listed([created(6, 'pecot github-ops')]), ...completed(6, 'pecot github-ops markdown-render zzz00000'), ...completed(5, NAME), SUCCESS]))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, IMPATIENT))
    thenStepSync('2 回目の起動の実行の結果を返す', () => {
      expect(outcome).toMatchObject({ kind: 'ok', runUrl: RUN_URL })
      expect(dispatchCount(github)).toBe(2)
    })
  })
})

describe('runOpsOperation の GitHub Enterprise Server での実行の探し方', () => {
  const ACCEPTED = { match: { method: 'POST', path: DISPATCHES, apiVersion: '2022-11-28' }, respond: { status: 204 }, times: 1 }

  it.for([
    { name: '実行の名前が name にある', listed: run('completed') },
    { name: '実行の名前が display_title にある', listed: { id: 5, name: 'pecot github-ops', display_title: 'pecot github-ops markdown-render abc12345', status: 'completed', html_url: RUN_URL } },
  ])('$name と、一覧の実行から結果を返す', async ({ name, listed }) => {
    await explains(`GitHub Enterprise Server での実行の探し方のテストです。条件が「${name}」の場合に、起動の応答に ID が無くても、一覧から実行を探して結果を返すことを確認します。`)
    const { client } = await givenStep('起動の応答が 204 で、実行の一覧に完了した実行がある', async () => await clientFor([rule('GET', BASE, 200, { default_branch: 'main' }), ACCEPTED, rule('GET', RUNS, 200, { workflow_runs: [listed] }), rule('GET', `${BASE}/actions/runs/5/jobs`, 200, { jobs: [{ id: 9, conclusion: 'success' }] }), rule('GET', `${BASE}/actions/jobs/9/logs`, 200, 'PECOT_RESULT {"ok":true,"result":{"sha":"abc"}}\n')], GHES))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('結果と実行の URL を返す', () => {
      expect(outcome).toEqual({ kind: 'ok', result: { sha: 'abc' }, runUrl: RUN_URL })
    })
  })

  it.for([
    { name: '起動した実行が一覧に現れない', listed: [], code: 'run-not-found' },
    { name: '一覧の実行が上限までに完了しない', listed: [run('in_progress')], code: 'timeout' },
  ])('$name と、起動し直さずに $code で止まる', async ({ name, listed, code }) => {
    await explains(`GitHub Enterprise Server で実行を完了まで進められない場合のテストです。条件が「${name}」の場合に、もう一度起動せず、\`${code}\` で止まることを確認します。`)
    const { github, client } = await givenStep(name, async () => await clientFor([rule('GET', BASE, 200, { default_branch: 'main' }), ACCEPTED, rule('GET', RUNS, 200, { workflow_runs: listed }), rule('GET', `${BASE}/actions/runs/5`, 200, run('in_progress'))], GHES))
    const outcome = await whenStep('markdown-render を起動して待つ', async () => await runOpsOperation(client, REPOSITORY, DISPATCH, FAST))
    thenStepSync('1 回だけ起動し、止まった理由を返す', () => {
      expect(outcome).toMatchObject({ kind: 'stopped', code })
      expect(dispatchCount(github)).toBe(1)
    })
  })
})

describe('parseOpsResult', () => {
  it('結果の行が無いログを渡すと、undefined を返す', async () => {
    await explains('job のログから結果の行を読む関数のテストです。`PECOT_RESULT` の行が無い場合に、`undefined` を返すことを確認します。')
    const log = await givenStep('結果の行の無いログがある', () => 'setup\nrun\n')
    const result = await whenStep('ログから結果を読む', () => parseOpsResult(log))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })
})
