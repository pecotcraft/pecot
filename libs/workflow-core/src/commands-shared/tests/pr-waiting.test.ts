/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は内部の状態を持つ */
/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// 待たれている Issue を待つ Issue の列を、判定で動かす。GitHub はサーバのテストダブルにする。
import { describe, expect, it, vi } from 'vitest'
import { givenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { useFakeDelay } from '../../../tests/_helpers/fake-delay.js'

import { capture } from '../../../tests/_helpers/captured-io.js'
import type { CapturedIo } from '../../../tests/_helpers/captured-io.js'
import { prerequisitesRule } from '../../../tests/_helpers/prerequisites.js'
import type { TargetSpec } from '../../../tests/_helpers/prerequisites.js'
import { timesOf } from '../../../tests/_helpers/fake-github/server.js'
import type { ResponseRule } from '../../../tests/_helpers/fake-github/server.js'
import { parseProjectConfig } from '../../domain/config.js'
import type { ProjectConfig } from '../../domain/config.js'
import { createIssueReference } from '../../domain/reference-parser.js'
import { createRepositoryReference } from '../../domain/repository-resolver.js'
import { graphqlRequests, startClient, useFakeGithub } from '../../infra/github/tests/fake-client.js'
import type { StartedClient } from '../../infra/github/tests/fake-client.js'
import type { BoardContext } from '../board-judgment.js'
import { createReadinessCache } from '../issue-readiness.js'
import { createOutput } from '../output.js'
import { moveIssuesWaitingFor } from '../pr-waiting.js'
import type { WaitingCheck } from '../pr-waiting.js'
// 案内のコマンドの形を登録する
import '../../../tests/_helpers/hint-commands.js'

testFeature('PA-ACTION-SESSION_FINISH')

// 時計のテストダブルは HTTP の待ちも進めてしまうので、待機だけを fake-delay のテストダブルに替える
vi.mock('node:timers/promises', async () => await import('../../../tests/_helpers/fake-delay.js'))

useFakeGithub()
useFakeDelay()

const HOME = createRepositoryReference('acme', 'demo')
const BRANCH = 'feat/demo/12'
const MOVED_13 = 'moved: #13 Blocked -> Ready (stackable on #12)\n'
const BOOM = { status: 500, body: { message: 'boom' } }

function config(): ProjectConfig {
  return parseProjectConfig({
    host: 'github.com',
    owner: 'acme',
    project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: { ready: 'o3', blocked: 'ob', active: 'o4' } } } },
    repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
  })
}

const graphql = (operation: string, data: unknown, variables?: Readonly<Record<string, unknown>>): ResponseRule => ({ match: { operation, ...variables !== undefined && { variables } }, respond: { status: 200, body: { data } }, times: 1 })
const failing = (operation: string): ResponseRule => ({ match: { operation }, respond: BOOM, times: timesOf(BOOM) })

// number の Issue を待つ Issue（blocking）。total が nodes より多いと、読めなかった分がある
function blockingRule(waiting: readonly number[], options: Readonly<{ number?: number, total?: number, state?: string }> = {}): ResponseRule {
  const nodes = waiting.map(other => ({ id: `I_demo_${String(other)}`, number: other, state: options.state ?? 'OPEN', repository: { owner: { login: 'acme' }, name: 'demo' } }))
  return graphql('GetIssueBlockingReferences', { repository: { issue: { blocking: { totalCount: options.total ?? nodes.length, nodes } } } }, { number: options.number ?? 12 })
}

// #13 のボードの項目。column が無ければボードに載っていない
function boardItemRule(column?: string): ResponseRule {
  const nodes = column === undefined ? [] : [{ id: 'PVTI_13', project: { id: 'PVT_1' }, fieldValues: { nodes: [{ field: { id: 'PVTSSF_workflow', name: 'pecot-status' }, name: column }] } }]
  const issue = { number: 13, title: '課題13', state: 'OPEN', url: 'https://github.com/acme/demo/issues/13', repository: { owner: { login: 'acme' }, name: 'demo' }, projectItems: { nodes } }
  return graphql('GetIssueBoardItem', { repository: { issue } }, { number: 13 })
}

// #13 の前提の読み取り。#12 のブランチに作った PR #21 が出る
const WAITING_TARGET: TargetSpec = { number: 13, blockedBy: [{ number: 12, branch: BRANCH, pullRequests: [{ number: 21, head: BRANCH }] }] }

const READY_WRITE_13 = graphql('UpdateProjectItemField', { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'PVTI_13' } } }, { itemId: 'PVTI_13', optionId: 'o3' })

interface Started extends StartedClient {
  readonly io: CapturedIo
  readonly context: BoardContext
}

async function start(rules: readonly ResponseRule[]): Promise<Started> {
  const started = await startClient(rules)
  const io = capture()
  const out = createOutput(false, io)
  return { ...started, io, context: { out, client: started.client, config: config(), home: HOME } }
}

const operationsOf = (started: Readonly<Started>): string[] => graphqlRequests(started.server).map(request => request.operation)

// 作った PR が判定に出ていれば確かめたことにする
const pullRequestCheck: WaitingCheck = {
  isReflected: judged => judged.prerequisites.some(({ issue }) => issue.pullRequests.some(pullRequest => pullRequest.number === 21)),
  unconfirmed: name => `unconfirmed ${name}`,
}

async function moveFor(started: Readonly<Started>, heads: readonly number[] = [12]): Promise<number> {
  const judged = await moveIssuesWaitingFor(started.context, { heads: heads.map(number => createIssueReference(HOME, number)), check: pullRequestCheck, isDryRun: false, cache: createReadinessCache() })
  return judged.length
}

describe('moveIssuesWaitingFor', () => {
  it.for([
    { name: 'Issue が無い', rules: [graphql('GetIssueBlockingReferences', { repository: { issue: null } })], expected: '' },
    { name: '依存関係に対応しない', rules: [{ match: { operation: 'GetIssueBlockingReferences' }, respond: { status: 200, body: { errors: [{ message: 'Field \'blocking\' doesn\'t exist on type \'Issue\'' }] } }, times: 1 }], expected: '' },
    { name: 'blocking が null', rules: [graphql('GetIssueBlockingReferences', { repository: { issue: { blocking: null } } })], expected: 'warning: could not read the Issues waiting for #12: blocking is null\n' },
  ])('待つ Issue の読み取りが次のとき（$name）、ボードを読まずに終える', async (row) => {
    await explains(`Issue を待つ Issue の列を動かす \`moveIssuesWaitingFor\` のテストです。待つ Issue を読み取れない場合（\`${row.name}\`）に、ボードを読まずに終えることを確認します。`)
    const started = await givenStep(`Issue 12 を待つ Issue を読み取れない（${row.name}）GitHub のテストダブルのサーバがある`, async () => await start(row.rules))
    const moved = await whenStep('Issue 12 を待つ Issue の列を動かす', async () => await moveFor(started))
    thenStepSync('ボードを読まずに終え、動かした Issue は 0 件になる', () => {
      expect(moved).toBe(0)
      expect(started.io.err.join('')).toBe(row.expected)
    })
  })

  it('待つ Issue の読み取りが API エラーなら、warning を出してボードを読まない', async () => {
    await explains('Issue を待つ Issue の列を動かす `moveIssuesWaitingFor` のテストです。待つ Issue の読み取りが API エラーの場合に、警告を出力し、ボードを読まないことを確認します。')
    const started = await givenStep('待つ Issue の読み取りが API エラーになる GitHub のテストダブルのサーバがある', async () => await start([failing('GetIssueBlockingReferences')]))
    const moved = await whenStep('Issue 12 を待つ Issue の列を動かす', async () => await moveFor(started))
    thenStepSync('警告を出力し、ボードを読まない', () => {
      expect(moved).toBe(0)
      expect(started.io.err.join('')).toMatch(/^warning: could not read the Issues waiting for #12: GraphQL query error: /u)
    })
  })

  it('待つ Issue を全件読めなければ、読めた分を動かしてから warning の行を出す', async () => {
    await explains('Issue を待つ Issue の列を動かす `moveIssuesWaitingFor` のテストです。待つ Issue を全件読めない場合に、読めた分の列を動かしてから警告を出力することを確認します。')
    const started = await givenStep('Issue 12 を待つ Issue が 2 件のうち 1 件だけ読める GitHub のテストダブルのサーバがある', async () => await start([blockingRule([13], { total: 2 }), boardItemRule('Blocked'), prerequisitesRule(WAITING_TARGET), READY_WRITE_13]))
    const moved = await whenStep('Issue 12 を待つ Issue の列を動かす', async () => await moveFor(started))
    thenStepSync('読めた 1 件の列を動かしてから警告を出力する', () => {
      expect(moved).toBe(1)
      expect(started.io.err.join('')).toBe(`${MOVED_13}warning: read 1 of 2 Issues waiting for #12; the rest were not moved\n`)
    })
  })

  it('閉じた待つ Issue とボードに載っていない待つ Issue は、判定を読まずに飛ばす', async () => {
    await explains('Issue を待つ Issue の列を動かす `moveIssuesWaitingFor` のテストです。閉じた Issue とボードに載っていない Issue の場合に、判定を読まずに飛ばすことを確認します。')
    const started = await givenStep('Issue 12 は Issue 13 に待たれ、Issue 15 は閉じた Issue 14 に待たれていて、Issue 13 はボードに載っていない GitHub のテストダブルのサーバがある', async () => await start([blockingRule([13]), blockingRule([14], { number: 15, state: 'CLOSED' }), boardItemRule()]))
    const moved = await whenStep('Issue 12 と 15 を待つ Issue の列を動かす', async () => await moveFor(started, [12, 15]))
    thenStepSync('判定を読まずに飛ばし、動かした Issue は 0 件になる', () => {
      expect(moved).toBe(0)
      expect({ stderr: started.io.err.join(''), operations: operationsOf(started) }).toEqual({ stderr: '', operations: ['GetIssueBlockingReferences', 'GetIssueBlockingReferences', 'GetIssueBoardItem'] })
    })
  })

  it('2 つの Issue が同じ Issue に待たれていると、その Issue を 1 回だけ読んで動かす', async () => {
    await explains('Issue を待つ Issue の列を動かす `moveIssuesWaitingFor` のテストです。2 つの Issue が同じ Issue に待たれている場合に、その Issue を 1 回だけ読んで動かすことを確認します。')
    const started = await givenStep('Issue 12 と 15 が同じ Issue 13 に待たれている GitHub のテストダブルのサーバがある', async () => await start([blockingRule([13]), blockingRule([13], { number: 15 }), boardItemRule('Blocked'), prerequisitesRule(WAITING_TARGET), READY_WRITE_13]))
    const moved = await whenStep('Issue 12 と 15 を待つ Issue の列を動かす', async () => await moveFor(started, [12, 15]))
    thenStepSync('待たれている Issue 13 を 1 回だけ読んで動かす', () => {
      expect(moved).toBe(1)
      expect(operationsOf(started).filter(operation => operation === 'GetIssueBoardItem')).toHaveLength(1)
    })
  })

  it('ボードの読み取りに失敗したなら、待たれている Issue を並べた warning を出して続ける', async () => {
    await explains('Issue を待つ Issue の列を動かす `moveIssuesWaitingFor` のテストです。ボードの読み取りが失敗したときは、待たれている Issue を並べた警告を出力して続けることを確認します。')
    const started = await givenStep('ボードの読み取りが API エラーになる GitHub のテストダブルのサーバがある', async () => await start([blockingRule([13]), failing('GetIssueBoardItem')]))
    const moved = await whenStep('Issue 12 を待つ Issue の列を動かす', async () => await moveFor(started))
    thenStepSync('待たれている Issue を並べた警告を出力して続ける', () => {
      expect(moved).toBe(0)
      expect(started.io.err.join('')).toMatch(/^warning: could not move the Issues waiting for #12: GraphQL query error: /u)
    })
  })

  it('待つ Issue の判定を読めなければ、列を動かさない', async () => {
    await explains('Issue を待つ Issue の列を動かす `moveIssuesWaitingFor` のテストです。待つ Issue の判定を読み取れない場合に、列を書き換えないことを確認します。')
    const started = await givenStep('待つ Issue の前提の読み取りが API エラーになる GitHub のテストダブルのサーバがある', async () => await start([blockingRule([13]), boardItemRule('Blocked'), failing('GetIssuePrerequisites')]))
    const moved = await whenStep('Issue 12 を待つ Issue の列を動かす', async () => await moveFor(started))
    thenStepSync('列を書き換えない', () => {
      expect(moved).toBe(1)
      expect(operationsOf(started)).not.toContain('UpdateProjectItemField')
    })
  })
})
