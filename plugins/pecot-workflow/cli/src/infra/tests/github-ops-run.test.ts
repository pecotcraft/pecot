// pecot-github-ops.yml の operation の起動と結果の読み取りを、GitHub のテストダブルのサーバで確かめる。
import { afterEach, describe, expect, it } from 'vitest'

import { CancelledError } from '@pecot/workflow-core/domain/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { API_PLACEHOLDER, startFakeGithub } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../../../libs/workflow-core/tests/_helpers/recording-diagnostics.js'
import { replayAsync, settledOf } from '../../../../../../libs/interface-spec/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, thenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { parseOpsResult, runOpsOperation } from '../github-ops-run.js'

useIsolatedEnvironment()

const REPOSITORY = { owner: 'acme', repository: 'app' }
const BASE = '/repos/acme/app'
const DISPATCHES = `${BASE}/actions/workflows/pecot-github-ops.yml/dispatches`
const RUN_URL = 'https://github.com/acme/app/actions/runs/5'
const DISPATCH: Parameters<typeof runOpsOperation>[2] = { operation: 'markdown-render', requestId: 'abc12345', params: { branch: 'pecot-render/abc12345' } }
const FAST = { pollMilliseconds: 10, limitMilliseconds: 200 }

function rule(method: string, path_: string, status: number, body: unknown): ResponseRule {
  return { match: { method, path: path_ }, respond: typeof body === 'string' ? { status, text: body } : { status, body }, times: 100 }
}

function run(status: string): Record<string, unknown> {
  return { id: 5, name: 'pecot github-ops markdown-render abc12345', status, html_url: RUN_URL }
}

// 起動を受け、1 回目の一覧は実行中、次の読み取りで完了した実行を返し、job のログに結果の行を出す
function finishedRun(resultLine: string): readonly ResponseRule[] {
  return [
    rule('GET', BASE, 200, { default_branch: 'trunk' }),
    rule('POST', DISPATCHES, 204, {}),
    rule('GET', `${BASE}/actions/workflows/pecot-github-ops.yml/runs`, 200, { workflow_runs: [run('in_progress')] }),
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

async function clientFor(rules: readonly ResponseRule[]): Promise<{ readonly github: FakeGithub, readonly client: GitHubClient }> {
  const github = await startFakeGithub(rules)
  opened.push(github)
  setEnvironment({ PECOT_GITHUB_API_URL: github.url })
  return { github, client: new GitHubClient({ token: 'gho_faketoken', diagnostics: ignoredDiagnostics }) }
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
    { name: '起動した実行が一覧に現れない', rules: [rule('POST', DISPATCHES, 204, {}), rule('GET', `${BASE}/actions/workflows/pecot-github-ops.yml/runs`, 200, { workflow_runs: [] })], code: 'run-not-found' },
    { name: '実行が上限までに完了しない', rules: [rule('POST', DISPATCHES, 204, {}), rule('GET', `${BASE}/actions/workflows/pecot-github-ops.yml/runs`, 200, { workflow_runs: [run('in_progress')] }), rule('GET', `${BASE}/actions/runs/5`, 200, run('in_progress'))], code: 'timeout' },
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
  it('実行の名前が display_title だけにあり、1 つ目の job のログを読めないと、次の job のログから結果を読む', async () => {
    await explains('実行と結果の探し方のテストです。実行の名前が `display_title` にあり、1 つ目の job のログが 404 の場合に、次の job のログの結果を返すことを確認します。既定のブランチを読めないときは、`main` で起動します。')
    const titled = { id: 5, name: 'pecot github-ops', display_title: 'pecot github-ops markdown-render abc12345', status: 'completed', html_url: RUN_URL }
    const { github, client } = await givenStep('実行の名前が display_title にあり、1 つ目の job のログが 404 になる', async () => await clientFor([
      rule('GET', BASE, 200, {}),
      rule('POST', DISPATCHES, 204, {}),
      rule('GET', `${BASE}/actions/workflows/pecot-github-ops.yml/runs`, 200, { workflow_runs: [titled] }),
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
      rule('POST', DISPATCHES, 204, {}),
      rule('GET', `${BASE}/actions/workflows/pecot-github-ops.yml/runs`, 200, { workflow_runs: [] }),
    ]))
    const running = await whenStep('取り消しの合図を渡して、markdown-render を起動する', async () => {
      const controller = new AbortController()
      if (delay === 0) controller.abort()
      else setTimeout(() => {
        controller.abort()
      }, delay)
      return await settledOf(async () => await runOpsOperation(client, REPOSITORY, DISPATCH, { pollMilliseconds: 5000, limitMilliseconds: 60_000 }, controller.signal))
    })
    await thenStep('取り消しの失敗を投げる', async () => {
      await expect(replayAsync(running)).rejects.toThrow(CancelledError)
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
