/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// auto-gate の action を、イベントと inputs を置いてプロセス内で呼んで確かめる。GitHub は偽サーバにする。
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { main } from '../../src/auto-gate.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../libs/workflow-core/tests/_helpers/environment.js'
import type { ResponseRule } from '../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { prerequisitesRule } from '../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import { step, stepSync } from '../../../libs/workflow-core/tests/_helpers/step.js'
import { makeTemporaryDirectory } from '../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../_helpers/explains.js'
import { verifies } from '../_helpers/verifies.js'
import { runActionCase, startGithub } from '../_helpers/action-case.js'
import type { ActionResult } from '../_helpers/action-case.js'
import type { AutoProjectOptions } from '../_helpers/auto-case.js'
import { AUTO_POSTED, AUTO_TOKEN, autoResult, boardItems, bot, botResult, issueComments, LABEL_PATH, labelRemoved, permissionOf, postedBody, prepareAuto, readOutputs, SECOND_CONFIG, statusUpdated, writesOf } from '../_helpers/auto-case.js'

useIsolatedEnvironment()

const BRANCH = 'feat/fix-x/7'
const HEAD = 'sha-head'
const REPOSITORY = { name: 'demo', full_name: 'acme/demo', owner: { login: 'acme' } }
const POSTED_LINE = 'created: auto result comment'
const REMOVED_LINE = 'removed: label pecot-auto from Issue acme/demo/7\n'
const FIXTURES = path.resolve(import.meta.dirname, '..', '_fixtures', 'workflow-run')
const FIXTURE_EVENT = z.object({ workflow_run: z.object({ head_sha: z.string() }) })

function eventFile(event: Readonly<Record<string, unknown>>): string {
  const file = path.join(makeTemporaryDirectory('pecot-auto-gate-'), 'event.json')
  writeFileSync(file, JSON.stringify(event), 'utf8')
  return file
}

function labeled(sender = 'alice'): string {
  return eventFile({ action: 'labeled', label: { name: 'pecot-auto' }, issue: { number: 7, state: 'open' }, sender: { login: sender }, repository: REPOSITORY })
}

function workflowRun(values: Readonly<Record<string, unknown>> = {}): string {
  const run = { conclusion: 'failure', head_branch: BRANCH, head_sha: HEAD, actor: { login: 'pecot-agent[bot]', type: 'Bot' }, created_at: '2026-11-24T09:00:00Z', head_repository: { full_name: 'acme/demo' }, pull_requests: [{ number: 11 }], name: 'CI', html_url: 'https://github.com/acme/demo/actions/runs/42', ...values }
  return eventFile({ action: 'completed', workflow_run: run, repository: REPOSITORY })
}

async function gate(name: string, file: string, inputs: Readonly<Record<string, string>> = {}): Promise<ActionResult> {
  setEnvironment({ GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: file })
  return await runActionCase(main, { token: AUTO_TOKEN, ...inputs })
}

function fixture(name: string): Readonly<{ file: string, sha: string }> {
  const file = path.join(FIXTURES, name)
  const event = FIXTURE_EVENT.parse(JSON.parse(readFileSync(file, 'utf8')))
  return { file, sha: event.workflow_run.head_sha }
}

function runJson(values: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return { issue: 'acme/demo/7', number: 7, kind: '', proceed: false, reason: '', branch: '', pr: 0, ci_attempts: 0, ...values }
}

function branchSha(sha = HEAD): ResponseRule {
  return { match: { method: 'GET', path: `/repos/acme/demo/git/ref/heads/${BRANCH}` }, respond: { status: 200, body: { object: { sha } } }, times: 1 }
}

function headRuns(conclusions: readonly (string | undefined)[] = ['success']): ResponseRule {
  const runs = conclusions.map((conclusion, index) => ({ id: index + 1, conclusion }))
  return { match: { method: 'GET', path: '/repos/acme/demo/actions/runs' }, respond: { status: 200, body: { total_count: runs.length, workflow_runs: runs } }, times: 1 }
}

describe('auto gate', () => {
  describe('issues のイベント', () => {
    it('書き込み権限を持つ人が Ready の Issue にラベルを付けると、kind が start で proceed が真の JSON を出し、何も書かない', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-01')
      await verifies(context, 'PA-AUTO-GATE-10')
      await explains('`auto-gate` の action の `issues` イベントのテストです。書き込み権限を持つ人が `Ready` の Issue にラベルを付けた場合に、`kind` が `start` で `proceed` が真の JSON を出し、何も書かないことを確認します。')
      prepareAuto()
      const github = await startGithub([permissionOf('alice', 'write'), prerequisitesRule({ number: 7, column: 'Ready' }), issueComments()])

      const outcome = await gate('issues', labeled())

      expect(outcome).toEqual({ code: 0, stdout: `${JSON.stringify(runJson({ kind: 'start', proceed: true }))}\n`, stderr: '' })
      expect(writesOf(github.requests())).toEqual([])
      expect(`${outcome.stdout}${outcome.stderr}`).not.toContain(AUTO_TOKEN)
    })

    it('進めるかと種類・Issue・ブランチを、outputs に出す', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-02')
      await explains('`auto-gate` の action の outputs のテストです。開いた PR のある `Ready` の Issue にラベルを付けた場合に、`proceed`・`kind`・`issue`・`number`・`branch` に判定した値を出すことを確認します。')
      const runner = prepareAuto()
      await startGithub([permissionOf('alice', 'write'), prerequisitesRule({ number: 7, column: 'Ready', branch: BRANCH, pullRequests: [{ number: 11, head: BRANCH }] }), issueComments()])

      await gate('issues', labeled())

      expect(readOutputs(runner.outputFile)).toEqual({ proceed: 'true', kind: 'resume', issue: 'acme/demo/7', number: '7', branch: BRANCH })
    })

    it('進めないときも、outputs の proceed を false にして出す', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-02')
      await explains('`auto-gate` の action の outputs のテストです。`[bot]` がラベルを付けて処理を進めない場合も、outputs の `proceed` を `false` にし、`kind` と `branch` を空にして出すことを確認します。')
      const runner = prepareAuto()
      await startGithub([])

      await gate('issues', labeled('renovate[bot]'))

      expect(readOutputs(runner.outputFile)).toEqual({ proceed: 'false', kind: '', issue: 'acme/demo/7', number: '7', branch: '' })
    })

    it('計画のコメントとブランチが無く、開いた PR だけがある Issue は、kind を resume にして、その PR を出す', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-14')
      await explains('`auto-gate` の action の `issues` イベントのテストです。計画のコメントとブランチが無く、開いた PR だけがある Issue の場合に、`kind` を `resume` にして、その PR を出力することを確認します。')
      prepareAuto()
      await startGithub([permissionOf('alice', 'write'), prerequisitesRule({ number: 7, column: 'Ready', pullRequests: [{ number: 11, head: BRANCH }] }), issueComments()])

      const outcome = await gate('issues', labeled())

      expect(JSON.parse(outcome.stdout)).toMatchObject({ kind: 'resume', proceed: true, branch: BRANCH, pr: 11 })
    })

    it.for([
      { name: 'read', permission: 'read', reason: 'the sender has no write permission' },
      { name: 'triage', permission: 'triage', reason: 'the sender has no write permission' },
    ])('ラベルを付けた人の権限が $name なら、Issue を読まずに proceed が偽の JSON と skipped の行を出す', async ({ permission, reason }, context) => {
      await verifies(context, 'PA-AUTO-GATE-03')
      await explains(`\`auto-gate\` の action の \`issues\` イベントのテストです。ラベルを付けた人の権限が \`${permission}\` の場合に、Issue を読まず、\`proceed\` が偽の JSON と \`skipped\` の行を出すことを確認します。`)
      prepareAuto()
      const github = await startGithub([permissionOf('alice', permission)])

      const outcome = await gate('issues', labeled())

      expect(outcome).toEqual({ code: 0, stdout: `${JSON.stringify(runJson({ reason }))}\n`, stderr: `skipped: automated fix for Issue acme/demo/7 (${reason})\n` })
      expect(writesOf(github.requests())).toEqual([])
    })

    it('ラベルを付けた人が [bot] なら、権限を読まず、proceed を偽にする', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-03')
      await explains('`auto-gate` の action の `issues` イベントのテストです。ラベルを付けた人が `[bot]` の場合に、権限を読まず、`proceed` を偽にすることを確認します。')
      prepareAuto()
      const github = await startGithub([])

      const outcome = await gate('issues', labeled('renovate[bot]'))

      expect(outcome.stdout).toBe(`${JSON.stringify(runJson({ reason: 'the sender is a bot' }))}\n`)
      expect(github.requests()).toEqual([])
    })

    it('Backlog の Issue なら、out-of-scope の結果のコメントを書いて起動ラベルを外し、proceed が偽の JSON を出して成功する', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-04')
      await explains('`auto-gate` の action の `issues` イベントのテストです。`Backlog` の Issue の場合に、`out-of-scope` の結果のコメントを書き、起動ラベルを外して、`proceed` が偽の JSON を出し成功することを確認します。')
      prepareAuto()
      const github = await startGithub([permissionOf('alice', 'write'), prerequisitesRule({ number: 7, column: 'Backlog' }), issueComments(), AUTO_POSTED, labelRemoved()])

      const outcome = await gate('issues', labeled())

      expect(outcome).toEqual({
        code: 0,
        stdout: `${JSON.stringify(runJson({ reason: 'the Issue is in Backlog' }))}\n`,
        stderr: `${POSTED_LINE} (out-of-scope) on Issue acme/demo/7\n${REMOVED_LINE}`,
      })
      const body = postedBody(github.requests())
      expect(body).toContain('`Backlog`')
      expect(body).toContain('<!-- pecot-auto: result=out-of-scope run=500 attempt=1 branch=- -->')
      expect(writesOf(github.requests())).toEqual(['POST /repos/acme/demo/issues/7/comments', `DELETE ${LABEL_PATH}`])
    })
  })

  describe('workflow_run のイベント', () => {
    it('自動処理が PR を作ったブランチの CI が落ちると、kind が ci-fix で proceed が真の JSON を出す', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-05')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。自動処理が PR を作ったブランチの CI が落ちた場合に、`kind` が `ci-fix` で `proceed` が真の JSON を出すことを確認します。')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created')]), branchSha()])

      const outcome = await gate('workflow_run', workflowRun())

      expect(outcome).toEqual({ code: 0, stdout: `${JSON.stringify(runJson({ kind: 'ci-fix', proceed: true, branch: BRANCH, pr: 11 }))}\n`, stderr: '' })
      expect(writesOf(github.requests())).toEqual([])
    })

    it('CI が通ると、ci-passed の結果のコメントを書き、ラベルと Status は書かない', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-06')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。CI が通った場合に、`ci-passed` の結果のコメントを書き、ラベルと Status は書かないことを確認します。')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created')]), branchSha(), headRuns(['success', undefined]), AUTO_POSTED])

      const outcome = await gate('workflow_run', workflowRun({ conclusion: 'success' }))

      expect(outcome.stdout).toBe(`${JSON.stringify(runJson({ kind: 'ci-passed', reason: 'the CI passed', branch: BRANCH, pr: 11 }))}\n`)
      expect(outcome.stderr).toBe(`${POSTED_LINE} (ci-passed) on Issue acme/demo/7\n`)
      expect(writesOf(github.requests())).toEqual(['POST /repos/acme/demo/issues/7/comments'])
    })

    it('CI を直した回数が上限に達していると、limit の結果のコメントを書き、Status を Needs Attention にして起動ラベルを外す', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-07')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。CI を直した回数が上限に達している場合に、`limit` の結果のコメントを書き、Status を `Needs Attention` にして起動ラベルを外すことを確認します。本文に、落ちている CI の名前と記録の URL があることも確認します。')
      prepareAuto()
      const comments = [botResult('pr-created'), botResult('ci-fix-pushed')]
      const github = await startGithub([issueComments(comments), branchSha(), boardItems(), AUTO_POSTED, statusUpdated('needs_attention'), labelRemoved()])

      const outcome = await gate('workflow_run', workflowRun(), { 'max-ci-attempts': '1' })

      expect(JSON.parse(outcome.stdout)).toEqual(runJson({ kind: 'ci-fix', reason: 'the CI fixes reached the limit (1 of 1)', branch: BRANCH, pr: 11, ci_attempts: 1 }))
      expect(outcome.stderr).toBe(`${POSTED_LINE} (limit) on Issue acme/demo/7\nset: Status of Issue acme/demo/7 to Needs Attention\n${REMOVED_LINE}`)
      expect(postedBody(github.requests())).toContain('CI を直す回数が上限（1 回）に達した')
      expect(postedBody(github.requests())).toContain('落ちている CI は `CI` だ。実行の記録は https://github.com/acme/demo/actions/runs/42 にある。')
    })

    it.for([
      { name: 'fork のブランチ', values: { head_repository: { full_name: 'mallory/demo' } }, reason: 'the run is from a fork' },
      { name: '末尾が Issue 番号でないブランチ', values: { head_branch: 'renovate/x' }, reason: 'the branch renovate/x does not end with an Issue number' },
    ])('$name の CI なら、何も読まず、proceed を偽にする', async ({ values, reason }, context) => {
      await verifies(context, 'PA-AUTO-GATE-08')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。fork のブランチなど処理の対象外の CI の場合に、何も読まず、`proceed` を偽にして理由を出すことを確認します。')
      prepareAuto()
      const github = await startGithub([])

      const outcome = await gate('workflow_run', workflowRun(values))

      expect(outcome.code).toBe(0)
      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason })
      expect(github.requests()).toEqual([])
    })

    it.for([
      { name: '自動処理が PR を作っていない', comments: [], sha: HEAD, reason: `no PR was created by the automation on ${BRANCH}` },
      { name: 'ブランチの先頭でない commit', comments: [botResult('pr-created')], sha: 'sha-newer', reason: `the run is not for the head of ${BRANCH}` },
      { name: 'CI が通った後に人が push した', comments: [botResult('pr-created'), bot(autoResult('ci-passed'), '2026-11-24T08:00:00Z')], sha: HEAD, reason: `${BRANCH} was pushed by a person after the CI passed` },
      { name: '自動処理が failed で止まった後に人が push した', comments: [botResult('pr-created'), botResult('failed')], sha: HEAD, reason: `${BRANCH} was pushed by a person after the automation stopped` },
    ])('$name ブランチの CI なら、何も書かず、proceed を偽にする', async ({ comments, sha, reason }, context) => {
      await verifies(context, 'PA-AUTO-GATE-09')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。自動処理の PR が無いなど処理の対象外のブランチの CI の場合に、何も書かず、`proceed` を偽にして理由を出すことを確認します。')
      prepareAuto()
      const github = await startGithub([issueComments(comments), branchSha(sha)])

      const outcome = await gate('workflow_run', workflowRun({ actor: { login: 'alice', type: 'User' } }))

      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason })
      expect(outcome.stderr).toBe(`skipped: automated fix for Issue acme/demo/7 (${reason})\n`)
      expect(writesOf(github.requests())).toEqual([])
    })

    it('CI が通っても、同じ commit のほかの run が落ちていれば、ci-passed を書かず、proceed を偽にする', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-13')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。CI が通っても同じ commit のほかの run が落ちている場合は、`ci-passed` を書かず、`proceed` を偽にすることを確認します。')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created')]), branchSha(), headRuns(['success', 'failure'])])

      const outcome = await gate('workflow_run', workflowRun({ conclusion: 'success' }))

      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason: `another CI run of ${HEAD} failed` })
      expect(writesOf(github.requests())).toEqual([])
    })

    it('同じ push の CI でもう ci-passed を書いていれば、ci-passed を重ねて書かない', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-13')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。同じ push の CI で `ci-passed` をすでに書いている場合に、`ci-passed` を重ねて書かず、`proceed` を偽にすることを確認します。')
      prepareAuto()
      const comments = [botResult('pr-created'), bot(autoResult('ci-passed'), '2026-11-24T10:00:00Z')]
      const github = await startGithub([issueComments(comments), branchSha(), headRuns()])

      const outcome = await gate('workflow_run', workflowRun({ conclusion: 'success' }))

      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason: `the CI already passed for this push of ${BRANCH}` })
      expect(writesOf(github.requests())).toEqual([])
    })
  })

  // 実物の run を REST で読んで包んだイベント。置き換えたのはリポ・Issue 番号・ブランチの名前だけ
  describe('実物の workflow_run のイベント', () => {
    it('自動処理の PR の CI が落ちた実物のイベントで、kind が ci-fix で proceed が真の JSON を出す', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-05')
      await explains('検証用のリポで落ちた CI の run から作ったイベントで、`auto-gate` の action を動かすテストです。`kind` が `ci-fix` で `proceed` が真になり、PR の番号を出すことを確認します。')
      const { file, sha } = fixture('ci-failed.json')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created')]), branchSha(sha)])

      const outcome = await step('実物のイベントで auto-gate を動かす', async () => await gate('workflow_run', file))

      stepSync('出力と書き込みを比べる', () => {
        expect(JSON.parse(outcome.stdout)).toEqual(runJson({ kind: 'ci-fix', proceed: true, branch: BRANCH, pr: 828 }))
        expect(writesOf(github.requests())).toEqual([])
      })
    })

    it('直した後の CI が通った実物のイベントで、ci-passed の結果のコメントを書く', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-06')
      await explains('検証用のリポで、直した後に通った CI の run から作ったイベントで、`auto-gate` の action を動かすテストです。`ci-passed` の結果のコメントだけを書くことを確認します。')
      const { file, sha } = fixture('ci-passed.json')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created'), botResult('ci-fix-pushed')]), branchSha(sha), headRuns(['success']), AUTO_POSTED])

      const outcome = await step('実物のイベントで auto-gate を動かす', async () => await gate('workflow_run', file))

      stepSync('出力と書き込みを比べる', () => {
        expect(JSON.parse(outcome.stdout)).toEqual(runJson({ kind: 'ci-passed', reason: 'the CI passed', branch: BRANCH, pr: 828, ci_attempts: 1 }))
        expect(writesOf(github.requests())).toEqual(['POST /repos/acme/demo/issues/7/comments'])
      })
    })

    it('上限の回数まで直しても CI が失敗した実物のイベントで、落ちている CI を書いた limit の結果のコメントを書く', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-07')
      await explains('検証用のリポで、上限の 1 回まで直しても失敗した CI の run から作ったイベントで、`auto-gate` の action を動かすテストです。CI の名前と実行の記録の URL を書いた `limit` の結果のコメントを書き、Status を `Needs Attention` にすることを確認します。')
      const { file, sha } = fixture('ci-limit.json')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created'), botResult('ci-fix-pushed')]), branchSha(sha), boardItems(), AUTO_POSTED, statusUpdated('needs_attention'), labelRemoved()])

      const outcome = await step('実物のイベントで auto-gate を動かす', async () => await gate('workflow_run', file, { 'max-ci-attempts': '1' }))

      stepSync('出力と結果のコメントを比べる', () => {
        expect(JSON.parse(outcome.stdout)).toEqual(runJson({ kind: 'ci-fix', reason: 'the CI fixes reached the limit (1 of 1)', branch: BRANCH, pr: 833, ci_attempts: 1 }))
        expect(postedBody(github.requests())).toContain('落ちている CI は `cuj-715-ci` だ。実行の記録は https://github.com/acme/demo/actions/runs/46251514353 にある。')
      })
    })

    it('人が作った PR の CI が失敗した実物のイベントで、何も書かずに proceed を偽にする', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-09')
      await explains('検証用のリポで、人が作った PR の CI の run から作ったイベントで、`auto-gate` の action を動かすテストです。Issue に自動処理の PR の目印が無いので、何も書かずに `proceed` を偽にすることを確認します。')
      const { file, sha } = fixture('human-pr.json')
      prepareAuto()
      const branch = { match: { method: 'GET', path: '/repos/acme/demo/git/ref/heads/cuj/715-vqdx/7' }, respond: { status: 200, body: { object: { sha } } }, times: 1 }
      const github = await startGithub([issueComments([]), branch])

      const outcome = await step('実物のイベントで auto-gate を動かす', async () => await gate('workflow_run', file))

      stepSync('出力と書き込みを比べる', () => {
        expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason: 'no PR was created by the automation on cuj/715-vqdx/7' })
        expect(writesOf(github.requests())).toEqual([])
      })
    })

    it('fork の PR の実物のイベントで、何も読まずに proceed を偽にする', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-08')
      await explains('公開のリポで fork の PR に起きた CI の run から作ったイベントで、`auto-gate` の action を動かすテストです。`head_repository` がリポと違う run を fork の run とし、GitHub を読まずに `proceed` を偽にすることを確認します。')
      const { file } = fixture('fork.json')
      prepareAuto()
      const github = await startGithub([])

      const outcome = await step('実物のイベントで auto-gate を動かす', async () => await gate('workflow_run', file))

      stepSync('出力と読み取りを比べる', () => {
        expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason: 'the run is from a fork' })
        expect(github.requests()).toEqual([])
      })
    })
  })

  describe('設定を選べないとき', () => {
    const NO_STATUS = 'the project config has no Status field (fields.status)'

    interface MissingRow {
      readonly name: string
      readonly options: AutoProjectOptions
      readonly project: string | undefined
      readonly reason: string
      readonly texts: readonly string[]
    }

    it('設定に fields.status が無いと、warning の行を出し、原因を書いた setup-missing のコメントを書いて起動ラベルを外し、成功する', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-11')
      await explains('`auto-gate` の action のテストです。設定に `fields.status` が無い場合に、原因と直し方を書いた `setup-missing` のコメントを書き、起動ラベルを外して step を成功にすることを確認します。')
      const runner = prepareAuto({ hasStatus: false })
      const github = await startGithub([permissionOf('alice', 'write'), AUTO_POSTED, labelRemoved()])

      const outcome = await step('書き込み権限を持つ人のラベルで auto-gate を動かす', async () => await gate('issues', labeled()))

      stepSync('出力と outputs を確かめる', () => {
        expect(outcome).toEqual({
          code: 0,
          stdout: `${JSON.stringify(runJson({ reason: NO_STATUS }))}\n`,
          stderr: `warning: ${NO_STATUS}\n  call project_activate with project: "1", owner: "acme"\n${POSTED_LINE} (setup-missing) on Issue acme/demo/7\n${REMOVED_LINE}`,
        })
        expect(readOutputs(runner.outputFile)).toEqual({ proceed: 'false', kind: '', issue: 'acme/demo/7', number: '7', branch: '' })
      })
      stepSync('コメントの本文と書き込みを確かめる', () => {
        const body = postedBody(github.requests())
        expect(body).toContain('<!-- pecot-auto: result=setup-missing run=500 attempt=1 branch=- -->')
        expect(body).toContain('プロジェクトの設定 `github.com_acme_board_acme` に、Status の欄（`fields.status`）が無い。')
        expect(body).toContain('pecot-workflow の MCP ツール `project_activate` で設定を作り直し、既定のブランチに入れる。')
        expect(writesOf(github.requests())).toEqual(['POST /repos/acme/demo/issues/7/comments', `DELETE ${LABEL_PATH}`])
      })
    })

    it.for([
      {
        name: '名前の設定が無い',
        options: {},
        project: 'no-such',
        reason: 'project config not found: no-such',
        texts: ['変数 `PECOT_AUTO_PROJECT` の値 `no-such` の設定が `.pecot/config/projects/` に無い。ある設定は `github.com_acme_board_acme` だ。', '変数 `PECOT_AUTO_PROJECT` を、ある設定の名前（`.json` を除く）にする。'],
      },
      {
        name: '名前の設定が無く、設定が 1 つも無い',
        options: { configs: 'none' },
        project: 'no-such',
        reason: 'project config not found: no-such',
        texts: ['`.pecot/config/projects/` には設定が 1 つも無い。', 'pecot-workflow の MCP ツール `project_activate` で設定を作って既定のブランチに入れ、変数 `PECOT_AUTO_PROJECT` をその名前にする。'],
      },
      {
        name: '設定が 1 つも無い',
        options: { configs: 'none' },
        project: undefined,
        reason: 'acme/demo is not in any project config',
        texts: ['既定のブランチの `.pecot/config/projects/` に、プロジェクトの設定が 1 つも無い。', 'pecot-workflow の MCP ツール `project_activate` で設定を作り、既定のブランチに入れる。'],
      },
      {
        name: 'リポを含む設定が無い',
        options: { configs: 'other-repo' },
        project: undefined,
        reason: 'acme/demo is not in any project config',
        texts: ['`acme/demo` を含むプロジェクトの設定が `.pecot/config/projects/` に無い。ある設定は `github.com_acme_board_acme` だ。', 'pecot-workflow の MCP ツール `project_link` でこのリポを設定に足し、既定のブランチに入れる。'],
      },
      {
        name: 'リポを含む設定が 2 つある',
        options: { configs: 'two' },
        project: undefined,
        reason: 'acme/demo is in 2 project configs',
        texts: [`このリポを含む設定は \`github.com_acme_board_acme\`・\`${SECOND_CONFIG}\` だ。`, '変数 `PECOT_AUTO_PROJECT` に、使う設定の名前（`.json` を除く）を置く。'],
      },
      {
        name: '名前の設定にリポが無い',
        options: { configs: 'other-repo' },
        project: 'github.com_acme_board_acme',
        reason: 'acme/demo is not in project config github.com_acme_board_acme',
        texts: ['変数 `PECOT_AUTO_PROJECT` の設定 `github.com_acme_board_acme` に、`acme/demo` が無い。', 'pecot-workflow の MCP ツール `project_link` で設定 `github.com_acme_board_acme` にこのリポを足して既定のブランチに入れる。'],
      },
      {
        name: '設定のファイルが JSON でない',
        options: { configs: 'invalid' },
        project: undefined,
        reason: 'invalid config file: ',
        texts: ['読めなかった理由は `invalid config file: .pecot/config/projects/github.com_acme_board_acme.json: ', 'ファイルの JSON を直すか、pecot-workflow の MCP ツール `project_activate` で設定を作り直して、既定のブランチに入れる。'],
      },
    ] satisfies readonly MissingRow[])('$name と、warning の行を出し、原因と直し方を書いた setup-missing のコメントを書いて起動ラベルを外す', async ({ name, options, project, reason, texts }, context) => {
      await verifies(context, 'PA-AUTO-GATE-11')
      await explains(`\`auto-gate\` の action のテストです。${name}ために設定を選べない場合に、原因と直し方を書いた \`setup-missing\` のコメントを書き、起動ラベルを外して \`proceed\` を偽にし、step を成功にすることを確認します。`)
      prepareAuto(options)
      const github = await startGithub([permissionOf('alice', 'write'), AUTO_POSTED, labelRemoved()])

      const outcome = await step('設定を選べない状態で auto-gate を動かす', async () => await gate('issues', labeled(), project === undefined ? {} : { project }))

      stepSync('出力を確かめる', () => {
        const written = `${POSTED_LINE} (setup-missing) on Issue acme/demo/7\n${REMOVED_LINE}`
        const [warning = ''] = outcome.stderr.split('\n', 1)
        expect(outcome.code).toBe(0)
        expect(warning.slice(0, `warning: ${reason}`.length)).toBe(`warning: ${reason}`)
        expect(outcome.stderr.slice(-written.length)).toBe(written)
        expect(JSON.parse(outcome.stdout)).toEqual(runJson({ reason: warning.slice('warning: '.length) }))
      })
      stepSync('コメントの本文と書き込みを確かめる', () => {
        const body = postedBody(github.requests())
        expect(body).toContain('<!-- pecot-auto: result=setup-missing run=500 attempt=1 branch=- -->')
        for (const text of texts) expect(body).toContain(text)
        expect(body).not.toContain(process.cwd())
        expect(writesOf(github.requests())).toEqual(['POST /repos/acme/demo/issues/7/comments', `DELETE ${LABEL_PATH}`])
      })
    })

    it.for([
      { name: '[bot]', sender: 'renovate[bot]', rules: [], reason: 'the sender is a bot' },
      { name: 'read の権限の人', sender: 'alice', rules: [permissionOf('alice', 'read')], reason: 'the sender has no write permission' },
    ])('ラベルを付けたのが $name なら、warning と skipped の行だけを出し、何も書かずに成功する', async ({ sender, rules, reason }, context) => {
      await verifies(context, 'PA-AUTO-GATE-15')
      await explains('`auto-gate` の action のテストです。設定を選べず、ラベルを付けたのが `[bot]` か書き込み権限の無い人の場合に、`warning` と `skipped` の行だけを出し、何も書かずに step を成功にすることを確認します。')
      prepareAuto({ configs: 'none' })
      const github = await startGithub(rules)

      const outcome = await step('設定の無い状態で auto-gate を動かす', async () => await gate('issues', labeled(sender)))

      stepSync('出力と書き込みを確かめる', () => {
        expect(outcome).toEqual({
          code: 0,
          stdout: `${JSON.stringify(runJson({ reason }))}\n`,
          stderr: `warning: acme/demo is not in any project config\n  available: (none)\nskipped: automated fix for Issue acme/demo/7 (${reason})\n`,
        })
        expect(writesOf(github.requests())).toEqual([])
      })
    })

    it('閉じた Issue なら、設定を選べなくても out-of-scope の結果のコメントを書く', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-04')
      await explains('`auto-gate` の action のテストです。設定を選べず、閉じた Issue にラベルが付いた場合に、`setup-missing` でなく `out-of-scope` の結果のコメントを書き、起動ラベルを外すことを確認します。')
      prepareAuto({ configs: 'none' })
      const github = await startGithub([permissionOf('alice', 'write'), AUTO_POSTED, labelRemoved()])
      const file = eventFile({ action: 'labeled', label: { name: 'pecot-auto' }, issue: { number: 7, state: 'closed' }, sender: { login: 'alice' }, repository: REPOSITORY })

      const outcome = await step('閉じた Issue のイベントで auto-gate を動かす', async () => await gate('issues', file))

      stepSync('出力とコメントを確かめる', () => {
        expect(outcome.code).toBe(0)
        expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, reason: 'the Issue is closed' })
        expect(outcome.stderr).toContain(`${POSTED_LINE} (out-of-scope) on Issue acme/demo/7\n${REMOVED_LINE}`)
        expect(postedBody(github.requests())).toContain('<!-- pecot-auto: result=out-of-scope run=500 attempt=1 branch=- -->')
      })
    })

    it('workflow_run で何も書かずに止める run なら、warning と skipped の行だけを出し、何も書かずに成功する', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-15')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。設定を選べず、自動処理が PR を作っていないブランチの CI の場合に、`warning` と `skipped` の行だけを出し、何も書かずに step を成功にすることを確認します。')
      prepareAuto({ configs: 'none' })
      const github = await startGithub([issueComments(), branchSha()])

      const outcome = await step('設定の無い状態で auto-gate を動かす', async () => await gate('workflow_run', workflowRun()))

      stepSync('出力と書き込みを確かめる', () => {
        const reason = `no PR was created by the automation on ${BRANCH}`
        expect(outcome).toEqual({
          code: 0,
          stdout: `${JSON.stringify(runJson({ reason }))}\n`,
          stderr: `warning: acme/demo is not in any project config\n  available: (none)\nskipped: automated fix for Issue acme/demo/7 (${reason})\n`,
        })
        expect(writesOf(github.requests())).toEqual([])
      })
    })

    it('workflow_run で ci-passed を書く run なら、ci-passed の代わりに setup-missing を書き、proceed を偽にする', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-11')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。設定を選べず、CI が通って `ci-passed` を書く run の場合に、代わりに原因を書いた `setup-missing` を書き、起動ラベルを外して `proceed` を偽にすることを確認します。')
      prepareAuto({ configs: 'none' })
      const github = await startGithub([issueComments([botResult('pr-created')]), branchSha(), headRuns(), AUTO_POSTED, labelRemoved()])

      const outcome = await step('設定の無い状態で、CI が通った run の auto-gate を動かす', async () => await gate('workflow_run', workflowRun({ conclusion: 'success' })))

      stepSync('出力とコメントを確かめる', () => {
        expect(outcome.code).toBe(0)
        expect(JSON.parse(outcome.stdout)).toEqual(runJson({ reason: 'acme/demo is not in any project config' }))
        expect(outcome.stderr).toBe(`warning: acme/demo is not in any project config\n  available: (none)\n${POSTED_LINE} (setup-missing) on Issue acme/demo/7\n${REMOVED_LINE}`)
        const body = postedBody(github.requests())
        expect(body).toContain(`<!-- pecot-auto: result=setup-missing run=500 attempt=1 branch=${BRANCH} -->`)
        expect(body).toContain('既定のブランチの `.pecot/config/projects/` に、プロジェクトの設定が 1 つも無い。')
      })
    })

    it('workflow_run で同じブランチの最後の結果が setup-missing なら、setup-missing を重ねて書かない', async (context) => {
      await verifies(context, 'PA-AUTO-GATE-15')
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。同じブランチに `setup-missing` を書いた後の CI の場合に、重ねて書かずに step を成功にすることを確認します。')
      prepareAuto({ configs: 'none' })
      const comments = [botResult('pr-created'), bot(autoResult('setup-missing', BRANCH, '400'))]
      const github = await startGithub([issueComments(comments), branchSha(), headRuns()])

      const outcome = await step('setup-missing を書いた後の CI の run で auto-gate を動かす', async () => await gate('workflow_run', workflowRun({ conclusion: 'success' })))

      stepSync('出力と書き込みを確かめる', () => {
        const reason = `setup-missing was already written for ${BRANCH}`
        expect(outcome).toEqual({
          code: 0,
          stdout: `${JSON.stringify(runJson({ reason }))}\n`,
          stderr: `warning: acme/demo is not in any project config\n  available: (none)\nskipped: automated fix for Issue acme/demo/7 (${reason})\n`,
        })
        expect(writesOf(github.requests())).toEqual([])
      })
    })
  })

  it('イベントのファイルが無いと、何も読まずに入力の誤りで止まる', async (context) => {
    await verifies(context, 'PA-AUTO-GATE-12')
    await explains('`auto-gate` の action のテストです。イベントのファイルが存在しない場合に、何も読まず、入力の誤りとして step を失敗にすることを確認します。')
    prepareAuto()
    const file = path.join(makeTemporaryDirectory('pecot-auto-gate-'), 'missing.json')
    const github = await startGithub([])

    const outcome = await gate('issues', file)

    expect(outcome).toEqual({ code: 1, stdout: '', stderr: `error: the event file (GITHUB_EVENT_PATH) does not exist: ${file}\n` })
    expect(github.requests()).toEqual([])
  })

  it('イベントのファイルが JSON でないと、入力の誤りで止まる', async (context) => {
    await verifies(context, 'PA-AUTO-GATE-12')
    await explains('`auto-gate` の action のテストです。イベントのファイルが JSON でない場合に、入力の誤りとして step を失敗にすることを確認します。')
    prepareAuto()
    const file = path.join(makeTemporaryDirectory('pecot-auto-gate-'), 'broken.json')
    writeFileSync(file, '{', 'utf8')
    await startGithub([])

    const outcome = await gate('issues', file)

    expect(outcome).toEqual({ code: 1, stdout: '', stderr: `error: the event file (GITHUB_EVENT_PATH) is not JSON: ${file}\n` })
  })

  it('issues・workflow_run 以外のイベントで起こされると、何も読まずに入力の誤りで止まる', async (context) => {
    await verifies(context, 'PA-AUTO-GATE-12')
    await explains('`auto-gate` の action のテストです。`push` のイベントで起動した場合に、何も読まず、入力の誤り（`event_name`）として終了コード 2 を返し、step を失敗にすることを確認します。')
    prepareAuto()
    const github = await startGithub([])

    const outcome = await gate('push', labeled())

    expect(outcome.code).toBe(2)
    expect(outcome.stderr).toMatch(/^error: invalid input: .*event_name/su)
    expect(github.requests()).toEqual([])
  })

  describe('読めないイベントと GitHub の失敗', () => {
    it.for([
      { name: 'repository.name', event: { issue: { number: 7, state: 'open' }, sender: { login: 'alice' }, repository: { owner: { login: 'acme' } } } },
      { name: 'issue.number', event: { issue: { state: 'open' }, sender: { login: 'alice' }, repository: REPOSITORY } },
      { name: 'issue.state of open or closed', event: { issue: { number: 7 }, sender: { login: 'alice' }, repository: REPOSITORY } },
    ])('issues のイベントに $name が無いと、何も読まずに入力の誤りで止まる', async ({ name, event }, context) => {
      await verifies(context, 'PA-AUTO-GATE-12')
      await explains(`\`auto-gate\` の action の \`issues\` イベントのテストです。イベントに \`${name}\` が無い場合に、何も読まず、入力の誤りとして step を失敗にすることを確認します。`)
      prepareAuto()
      const github = await startGithub([])

      const outcome = await gate('issues', eventFile(event))

      expect(outcome).toEqual({ code: 1, stdout: '', stderr: `error: the event has no ${name}\n` })
      expect(github.requests()).toEqual([])
    })

    it('ラベルを付けた人の権限を読めないと、Issue を読まずに proceed を偽にする', async () => {
      await explains('`auto-gate` の action の `issues` イベントのテストです。ラベルを付けた人の権限を読めない場合に、Issue を読まず、`proceed` を偽にすることを確認します。')
      prepareAuto()
      const github = await startGithub([{ match: { method: 'GET', path: '/repos/acme/demo/collaborators/alice/permission' }, respond: { status: 404, body: { message: 'Not Found' } }, times: 1 }])

      const outcome = await gate('issues', labeled())

      expect(outcome.code).toBe(0)
      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false })
      expect(writesOf(github.requests())).toEqual([])
    })

    it('Issue の読み取りが GitHub の失敗で止まると、Issue を示して止まる', async () => {
      await explains('`auto-gate` の action の `issues` イベントのテストです。Issue の読み取りが GitHub の失敗で止まる場合に、Issue を示すエラーを出して step を失敗にすることを確認します。')
      prepareAuto()
      const github = await startGithub([permissionOf('alice', 'write'), { match: { operation: 'GetIssuePrerequisites' }, respond: { status: 500, body: { message: 'boom' } }, times: 1 }])

      const outcome = await gate('issues', labeled())

      expect(outcome.code).toBe(1)
      expect(outcome.stderr).toMatch(/^error: could not read Issue acme\/demo\/7: /u)
      expect(writesOf(github.requests())).toEqual([])
    })

    it('Blocked の Issue の前提を判定できないと、前提を blocked とだけ書いて、proceed を偽にする', async () => {
      await explains('`auto-gate` の action の `issues` イベントのテストです。`Blocked` の Issue の前提を判定できない場合に、前提を `blocked` とだけ書き、`proceed` を偽にすることを確認します。')
      prepareAuto()
      const blocker = { number: 3, column: 'In Review', branch: 'feat/3', pullRequests: [{ number: 30, base: 'feat/2' }] }
      const github = await startGithub([
        permissionOf('alice', 'write'),
        prerequisitesRule({ number: 7, column: 'Blocked', blockedBy: [blocker] }),
        { match: { operation: 'ListPullRequestsByHead' }, respond: { status: 500, body: { message: 'boom' } }, times: 1 },
        issueComments(),
        AUTO_POSTED,
        labelRemoved(),
      ])

      const outcome = await gate('issues', labeled())

      expect(outcome.code).toBe(0)
      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false })
      expect(postedBody(github.requests())).toContain('待っている前提は `blocked` だ')
    })

    it('Blocked の Issue なら、残る前提を本文に書いて、proceed を偽にする', async () => {
      await explains('`auto-gate` の action の `issues` イベントのテストです。`Blocked` の Issue の場合に、残る前提を本文に書き、`proceed` を偽にすることを確認します。')
      prepareAuto()
      const github = await startGithub([
        permissionOf('alice', 'write'),
        prerequisitesRule({ number: 7, column: 'Blocked', blockedBy: [{ number: 3, column: 'In Progress' }] }),
        issueComments(),
        AUTO_POSTED,
        labelRemoved(),
      ])

      const outcome = await gate('issues', labeled())

      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false })
      expect(postedBody(github.requests())).toContain('待っている前提は `blocked by #3 (not in review: #3 (not started))` だ')
    })

    it('終わっていない run の conclusion が null で、PR が無いと、何も読まず、PR の番号を 0 にする', async () => {
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。`conclusion` が `null` で PR が無い場合に、何も読まず、PR の番号を 0 にして `proceed` を偽にすることを確認します。')
      prepareAuto()
      const github = await startGithub([])

      // eslint-disable-next-line unicorn/no-null -- イベントの JSON の null（終わっていない run）
      const outcome = await gate('workflow_run', workflowRun({ conclusion: null, pull_requests: [] }))

      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false, pr: 0 })
      expect(github.requests()).toEqual([])
    })

    it('CI のブランチがもう無いと、proceed を偽にする', async () => {
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。CI のブランチがすでに存在しない場合に、`proceed` を偽にし、何も書かないことを確認します。')
      prepareAuto()
      const github = await startGithub([issueComments([botResult('pr-created')]), { match: { method: 'GET', path: `/repos/acme/demo/git/ref/heads/${BRANCH}` }, respond: { status: 404, body: { message: 'Not Found' } }, times: 1 }])

      const outcome = await gate('workflow_run', workflowRun())

      expect(JSON.parse(outcome.stdout)).toMatchObject({ proceed: false })
      expect(writesOf(github.requests())).toEqual([])
    })

    it('CI のブランチの読み取りが GitHub の失敗で止まると、ブランチを示して止まる', async () => {
      await explains('`auto-gate` の action の `workflow_run` イベントのテストです。CI のブランチの読み取りが GitHub の失敗で止まる場合に、ブランチを示すエラーを出して step を失敗にすることを確認します。')
      prepareAuto()
      await startGithub([issueComments([botResult('pr-created')]), { match: { method: 'GET', path: `/repos/acme/demo/git/ref/heads/${BRANCH}` }, respond: { status: 500, body: { message: 'boom' } }, times: 1 }])

      const outcome = await gate('workflow_run', workflowRun())

      expect(outcome.code).toBe(1)
      expect(outcome.stderr).toMatch(new RegExp(`^error: could not read the branch ${BRANCH}: `, 'u'))
    })
  })
})
