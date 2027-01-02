/**
@module-tag component-integration
*/
// Issue の前提の読み取りと判定。GitHub はサーバのテストダブルにする。
import { describe, expect, it } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { prerequisitesData, prerequisitesRule } from '../../../tests/_helpers/prerequisites.js'
import type { PullRequestSpec } from '../../../tests/_helpers/prerequisites.js'
import type { ResponseRule } from '../../../tests/_helpers/fake-github/server.js'
import { parseProjectConfig } from '../../domain/config.js'
import type { ProjectConfig } from '../../domain/config.js'
import { createIssueReference } from '../../domain/reference-parser.js'
import { createRepositoryReference } from '../../domain/repository-resolver.js'
import { graphqlError, rejection, startClient, useFakeGithub } from '../../infra/github/tests/fake-client.js'
import { DependenciesUnsupportedError } from '../../infra/github/errors.js'
import type { GitHubClient } from '../../infra/github/index.js'
import {
  blockedByReadCount,
  createReadinessCache,
  judgeAssuming,
  judgeSnapshot,
  readIssueSnapshot,
  readIssueSnapshotWithReadout,
} from '../issue-readiness.js'
import type { IssueReadiness, IssueSnapshot, JudgedIssue, ReadinessCache, UnreadableIssue } from '../issue-readiness.js'

testFeature('PA-ACTION-BOARD_SYNC')

useFakeGithub()

const DEMO = createRepositoryReference('acme', 'demo')
const TARGET = createIssueReference(DEMO, 1)
const BOOM = 'GraphQL query error: {\'message\': \'boom\'}'

const UNSUPPORTED_RULE: ResponseRule = { match: { operation: 'GetIssuePrerequisites' }, respond: { status: 200, body: { errors: [{ message: 'Field \'blockedBy\' doesn\'t exist on type \'Issue\'' }] } }, times: 1 }

function config(developBranch = 'main'): ProjectConfig {
  return parseProjectConfig({
    host: 'github.com',
    owner: 'acme',
    project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: { ready: 'o3', blocked: 'ob' } } } },
    repositories: [{ owner: 'acme', name: 'demo', develop_branch: developBranch }],
  })
}

// head が feat/3 で base が main の PR
function pullRequestNode(number: number): unknown {
  return { number, state: 'OPEN', headRefName: 'feat/3', baseRefName: 'main', isDraft: false, isCrossRepository: false, repository: { owner: { login: 'acme' }, name: 'demo' } }
}

// head が feat/3 の PR を引く応答
function byHead(nodes: readonly unknown[], hasNextPage = false): ResponseRule {
  const data = { repository: { pullRequests: { pageInfo: { hasNextPage }, nodes } } }
  return { match: { operation: 'ListPullRequestsByHead', variables: { headRefName: 'feat/3' } }, respond: { status: 200, body: { data } }, times: 1 }
}

// 前提の #2 が、開発ブランチに届かない feat/3 を base に持つ PR を持つ
function stackedOnFeature(): ResponseRule {
  const pullRequests: PullRequestSpec[] = [{ number: 20, head: 'feat/2', base: 'feat/3' }]
  return prerequisitesRule({ number: 1, column: 'Blocked', blockedBy: [{ number: 2, column: 'Active', branch: 'feat/2', pullRequests }] })
}

// 前提の #2 が閉じていて、その PR が feat/3 へマージされている
function mergedIntoFeature(): ResponseRule {
  return prerequisitesRule({ number: 1, column: 'Blocked', blockedBy: [{ number: 2, state: 'CLOSED', pullRequests: [{ number: 20, state: 'MERGED', head: 'feat/2', base: 'feat/3' }] }] })
}

// head のブランチの PR が 1 本あり、base へマージされている
function mergedFrom(head: string, base: string, mergedAt: string): ResponseRule {
  const node = { number: 40, state: 'MERGED', headRefName: head, baseRefName: base, isDraft: false, isCrossRepository: false, mergedAt, repository: { owner: { login: 'acme' }, name: 'demo' } }
  return { match: { operation: 'ListPullRequestsByHead', variables: { headRefName: head } }, respond: { status: 200, body: { data: { repository: { pullRequests: { pageInfo: { hasNextPage: false }, nodes: [node] } } } } }, times: 1 }
}

function judgedOf(result: IssueReadiness): JudgedIssue {
  if (result.kind === 'unreadable') throw new Error(`not judged: ${result.reason}`)
  return result
}

function snapshotOf(result: IssueSnapshot | UnreadableIssue): IssueSnapshot {
  if (result.kind === 'unreadable') throw new Error(result.reason)
  return result
}

async function readSnapshot(rules: readonly ResponseRule[]): Promise<IssueSnapshot | UnreadableIssue> {
  const { client } = await startClient(rules)
  return await readIssueSnapshot(client, config(), TARGET)
}

// 読み取りから判定までを通す。読めなかった Issue は判定しない
async function readIssueReadiness(client: Readonly<GitHubClient>, cache: ReadinessCache): Promise<IssueReadiness> {
  const snapshot = await readIssueSnapshot(client, config(), TARGET)
  return snapshot.kind === 'unreadable' ? snapshot : await judgeSnapshot(client, snapshot, cache)
}

async function readJudged(rules: readonly ResponseRule[]): Promise<JudgedIssue> {
  const { client } = await startClient(rules)
  return judgedOf(await readIssueReadiness(client, createReadinessCache()))
}

describe('blockedByReadCount', () => {
  it.for([
    { name: '一覧の件数が不明', listed: undefined, expected: undefined },
    { name: '一覧の件数が下限より少ない', listed: 2, expected: 8 },
    { name: '一覧の件数が上限より多い', listed: 1000, expected: 50 },
  ])('$name の場合、前提の読み込み件数は $expected になる', async ({ name, listed, expected }) => {
    await explains(`前提の一覧から読み込む件数を決める関数（\`blockedByReadCount\`）のテストです。${name}の場合に、読み込む件数が \`${String(expected)}\` になることを確認します。`)
    const input = givenStepSync(`${name}状態がある`, () => listed)
    const count = whenStepSync('前提の一覧から読み込む件数を決める', () => blockedByReadCount(input))
    thenStepSync(`読み込む件数は ${String(expected)} になる`, () => {
      expect(count).toBe(expected)
    })
  })
})

describe('readIssueSnapshot', () => {
  it('対象の Issue と前提を読み込み、親の Issue と開発ブランチの情報を付ける', async () => {
    await explains('Issue と前提を読み取る関数（`readIssueSnapshot`）のテストです。タイトル・前提のタイトルの対応・親の Issue・開発ブランチを取得でき、前提が 1 件読み込まれることを確認します。')
    const rule = givenStepSync('タイトル T・親の Issue 9・完了した前提 2 を返す GitHub のテストダブルのサーバの応答がある', () => prerequisitesRule({ number: 1, title: 'T', column: 'Ready', parent: { number: 9 }, blockedBy: [{ number: 2, title: '前提', state: 'CLOSED' }] }))
    const { title, titles, parent, developmentBranch, malformedReason, prerequisites } = await whenStep('Issue の状態を読む', async () => snapshotOf(await readSnapshot([rule])))
    thenStepSync('タイトル・前提のタイトルの対応・親の Issue・開発ブランチを取得し、前提を 1 件読み込む', () => {
      expect({ title, titles, parent, developmentBranch, malformedReason, prerequisites: prerequisites.length }).toEqual({
        title: 'T',
        titles: new Map([['acme/demo#2', '前提']]),
        parent: { repository: DEMO, number: 9 },
        developmentBranch: 'main',
        malformedReason: undefined,
        prerequisites: 1,
      })
    })
  })

  it('本文の Waits for merge の節を解釈できない場合は、その理由を持つ', async () => {
    await explains('本文の `## Waits for merge` の節が、箇条書きになっていない場合のテストです。読み取り結果が、解釈できない理由（`not a list item: なにか`）を持つことを確認します。')
    const rule = givenStepSync('Waits for merge の節が箇条書きになっていない本文を返す GitHub のテストダブルのサーバの応答がある', () => prerequisitesRule({ number: 1, body: '## Waits for merge\n\nなにか\n' }))
    const snapshot = await whenStep('Issue の状態を読む', async () => snapshotOf(await readSnapshot([rule])))
    thenStepSync('解釈できない理由を持つ', () => {
      expect(snapshot.malformedReason).toBe('not a list item: なにか')
    })
  })

  it('API が失敗した場合は、読み取れなかった理由（unreadable）を返す', async () => {
    await explains('前提を取得する API が失敗した場合のテストです。`kind` が `unreadable` で、エラーの内容を理由に持つ結果を返すことを確認します。')
    const rule = givenStepSync('前提の取得がエラーになる GitHub のテストダブルのサーバの応答がある', () => graphqlError('GetIssuePrerequisites', 'boom'))
    const result = await whenStep('Issue の状態を読む', async () => await readSnapshot([rule]))
    thenStepSync('エラーの内容を理由に持つ unreadable を返す', () => {
      expect(result).toEqual({ kind: 'unreadable', reason: BOOM })
    })
  })

  it('前提の一覧が部分的なエラーで取得できない場合は、その理由を返す', async () => {
    await explains('GraphQL の応答が、前提の一覧（`blockedBy`）についてだけエラーを含む場合のテストです。`blockedBy could not be read: denied` を理由に持つ `unreadable` を返すことを確認します。')
    const rule = givenStepSync('blockedBy についてだけエラーを含む応答を返す GitHub のテストダブルのサーバの応答がある', (): ResponseRule => {
      const body = { data: prerequisitesData({ number: 1 }), errors: [{ message: 'denied', path: ['repository', 'issue', 'blockedBy'] }] }
      return { match: { operation: 'GetIssuePrerequisites' }, respond: { status: 200, body }, times: 1 }
    })
    const result = await whenStep('Issue の状態を読む', async () => await readSnapshot([rule]))
    thenStepSync('blockedBy を読めなかった理由を持つ unreadable を返す', () => {
      expect(result).toEqual({ kind: 'unreadable', reason: 'blockedBy could not be read: denied' })
    })
  })

  it('依存関係に対応していない GHES の場合は、DependenciesUnsupportedError が発生する', async () => {
    await explains('GitHub Enterprise Server が `blockedBy` に対応していない場合のテストです。`DependenciesUnsupportedError` が発生することを確認します。')
    const rule = givenStepSync('blockedBy フィールドは存在しないと応答する GitHub のテストダブルのサーバの応答がある', () => UNSUPPORTED_RULE)
    const error = await whenStep('Issue の状態を読む', async () => await rejection(readSnapshot([rule])))
    thenStepSync('DependenciesUnsupportedError を発生させる', () => {
      expect(error).toBeInstanceOf(DependenciesUnsupportedError)
    })
  })

  it('readIssueSnapshotWithReadout は、判定用のデータに加えて、対象の Issue の本文と子 Issue の数も返す', async () => {
    await explains('`readIssueSnapshotWithReadout` のテストです。判定用のデータに加えて、対象の Issue の本文と子 Issue の数を返すことを確認します。')
    const { client } = await givenStep('本文と 2 件の子 Issue を持つ Issue 1 を返す GitHub のテストダブルのサーバがある', async () => await startClient([prerequisitesRule({ number: 1, body: '本文の中身', subIssues: 2 })]))
    const read = await whenStep('本文と子 Issue の数も合わせて Issue の状態を読む', async () => await readIssueSnapshotWithReadout(client, config(), TARGET))
    thenStepSync('判定用のデータに加えて、本文と子 Issue の数を返す', () => {
      expect(read.kind === 'read' ? { body: read.issue.body, subIssues: read.issue.subIssuesTotal } : read).toEqual({ body: '本文の中身', subIssues: 2 })
    })
  })
})

describe('judgeSnapshot', () => {
  it('前提が完了していないのに開発ブランチが設定されていない場合は、読み取り結果を添えて判定不能（unreadable）にする', async () => {
    await explains('前提が完了していない Issue で、リポジトリに `develop_branch` が設定されていない場合のテストです。`develop_branch is not set for acme/demo` を理由に持ち、読み取り結果を含む `unreadable` を返すことを確認します。')
    const { client } = await givenStep('未完了の前提 2 を持つ Issue 1 を返す GitHub のテストダブルのサーバがある', async () => await startClient([prerequisitesRule({ number: 1, blockedBy: [{ number: 2 }] })]))
    const snapshot = await givenStep('develop_branch が設定されていない設定で読んだ Issue 1 の状態がある', async () => snapshotOf(await readIssueSnapshot(client, config(''), TARGET)))
    const judged = await whenStep('Issue の状態を判定する', async () => await judgeSnapshot(client, snapshot, createReadinessCache()))
    thenStepSync('develop_branch が未設定である理由を持ち、読み取り結果を含む unreadable を返す', () => {
      expect(judged).toEqual({ kind: 'unreadable', reason: 'develop_branch is not set for acme/demo', snapshot })
    })
  })

  it('前提の PR の base ブランチを head に持つ PR を追加で取得し、開発ブランチまでたどる', async () => {
    await explains('前提の PR が、開発ブランチに届かないブランチを base に持つ場合のテストです。その base を head に持つ PR を追加で取得し、スタック可（`stackable`）と判定して、スタック先を返すことを確認します。')
    const rules = givenStepSync('前提の PR の base が feat/3 で、feat/3 を head に持つ PR が 1 本ある GitHub のテストダブルのサーバの応答がある', () => [stackedOnFeature(), byHead([pullRequestNode(30)])])
    const { readiness } = await whenStep('Issue の着手可否を判定する', async () => await readJudged(rules))
    thenStepSync('スタック可と判定して、スタック先を返す', () => {
      expect({ kind: readiness?.kind, stackOn: readiness?.stackOn }).toEqual({ kind: 'stackable', stackOn: { branch: 'feat/2', issue: createIssueReference(DEMO, 2) } })
    })
  })

  it('追加で取得した PR が 1 本に決まらない場合は、判定が diverged のままになる', async () => {
    await explains('base を head に持つ PR が 2 本ある場合のテストです。スタック先を 1 本に決められず、判定の理由が `diverged` のままになることを確認します。')
    const rules = givenStepSync('前提の PR の base が feat/3 で、feat/3 を head に持つ PR が 2 本ある GitHub のテストダブルのサーバの応答がある', () => [stackedOnFeature(), byHead([pullRequestNode(30), pullRequestNode(31)])])
    const { readiness } = await whenStep('Issue の着手可否を判定する', async () => await readJudged(rules))
    thenStepSync('スタック先を 1 本に決められず、判定の理由が diverged のままになる', () => {
      expect(readiness?.reason?.code).toBe('diverged')
    })
  })

  it('PR の一覧に次のページがある場合は、スタック先を決めず、判定が diverged のままになる', async () => {
    await explains('base を head に持つ PR の一覧に、次のページがある場合のテストです。一覧の PR を使わず、判定の理由が `diverged` のままになることを確認します。')
    const rules = givenStepSync('feat/3 を head に持つ PR の一覧に次のページがある GitHub のテストダブルのサーバの応答がある', () => [stackedOnFeature(), byHead([pullRequestNode(30)], true)])
    const { readiness } = await whenStep('Issue の着手可否を判定する', async () => await readJudged(rules))
    thenStepSync('一覧の PR を使わず、判定の理由が diverged のままになる', () => {
      expect(readiness?.reason?.code).toBe('diverged')
    })
  })

  it('同じ head の PR の取得結果は、キャッシュを再利用する', async () => {
    await explains('同じ Issue を 2 回判定する場合のテストです。2 回目は、PR の取得結果を保存したキャッシュを再利用し、1 回目と同じ判定になることを確認します。')
    const { client } = await givenStep('同じ Issue の判定に 2 回答える GitHub のテストダブルのサーバがある', async () => await startClient([stackedOnFeature(), stackedOnFeature(), byHead([pullRequestNode(30)])]))
    const cache = givenStepSync('PR の取得結果を保存するキャッシュがある', () => createReadinessCache())
    const first = await whenStep('Issue の着手可否を 1 回目に判定する', async () => judgedOf(await readIssueReadiness(client, cache)))
    const second = await whenStep('同じキャッシュで Issue の着手可否を 2 回目に判定する', async () => judgedOf(await readIssueReadiness(client, cache)))
    thenStepSync('2 回目はキャッシュを再利用し、1 回目と同じ判定になる', () => {
      expect(second.readiness).toEqual(first.readiness)
    })
  })

  it('閉じた前提のマージ先を、開発ブランチに届くまで順に取得する', async () => {
    await explains('閉じた前提の PR が開発ブランチ以外へマージされた場合のテストです。マージ先のブランチの PR を順に取得し、開発ブランチに届くと着手できる（`startable`）と判定することを確認します。')
    const rules = givenStepSync('前提の PR が feat/3 へ、feat/3 が feat/2 へ、feat/2 が main へ順にマージされた応答がある', () => [mergedIntoFeature(), mergedFrom('feat/3', 'feat/2', '2026-01-03T00:00:00Z'), mergedFrom('feat/2', 'main', '2026-01-04T00:00:00Z')])
    const { readiness } = await whenStep('Issue の着手可否を判定する', async () => await readJudged(rules))
    thenStepSync('startable と判定する', () => {
      expect(readiness?.kind).toBe('startable')
    })
  })

  it('マージ先のブランチの PR の一覧に次のページがあり、開発ブランチに届くかが決まらない場合は、判定不能（unreadable）にする', async () => {
    await explains('マージ先のブランチの PR の一覧に、次のページがある場合のテストです。着手できると判定せず、理由を持つ `unreadable` を返すことを確認します。')
    const { client } = await givenStep('feat/3 の PR の一覧に次のページがある GitHub のテストダブルのサーバがある', async () => await startClient([mergedIntoFeature(), byHead([], true)]))
    const result = await whenStep('Issue の着手可否を判定する', async () => await readIssueReadiness(client, createReadinessCache()))
    thenStepSync('前提の番号を含む理由で、unreadable を返す', () => {
      expect(result.kind === 'unreadable' ? result.reason : result).toBe('could not trace whether the merged pull requests of #2 are in main: too many pull requests or branches to read')
    })
  })

  it('PR の追加取得に失敗した場合は、読み取り結果を添えて判定不能（unreadable）にする', async () => {
    await explains('前提の PR の追加取得が失敗した場合のテストです。エラーの内容を理由に持ち、読み取り結果を含む `unreadable` を返すことを確認します。')
    const { client } = await givenStep('前提の PR の追加取得がエラーになる GitHub のテストダブルのサーバがある', async () => await startClient([stackedOnFeature(), graphqlError('ListPullRequestsByHead', 'boom')]))
    const result = await whenStep('Issue の着手可否を判定する', async () => await readIssueReadiness(client, createReadinessCache()))
    thenStepSync('エラーの内容を理由に持ち、読み取り結果を含む unreadable を返す', () => {
      expect(result.kind === 'unreadable' ? { reason: result.reason, hasSnapshot: result.snapshot !== undefined } : result).toEqual({ reason: BOOM, hasSnapshot: true })
    })
  })

  it('取得に失敗した Issue は、判定せずに unreadable のまま返す', async () => {
    await explains('Issue の取得に失敗した場合のテストです。判定は行わず、取得の失敗を示す `unreadable` をそのまま返すことを確認します。')
    const { client } = await givenStep('Issue の取得がエラーになる GitHub のテストダブルのサーバがある', async () => await startClient([graphqlError('GetIssuePrerequisites', 'boom')]))
    const result = await whenStep('Issue の着手可否を判定する', async () => await readIssueReadiness(client, createReadinessCache()))
    thenStepSync('判定せず、取得の失敗を示す unreadable をそのまま返す', () => {
      expect(result).toEqual({ kind: 'unreadable', reason: BOOM })
    })
  })
})

describe('judgeAssuming', () => {
  it('前提を置き換えて、判定をやり直す', async () => {
    await explains('前提を仮定して判定する関数（`judgeAssuming`）のテストです。未完了の前提によって `blocked` だった Issue が、前提を空に置き換えると `startable` になることを確認します。')
    const { client } = await givenStep('未完了の前提 2 を持つ Blocked 列の Issue 1 を返す GitHub のテストダブルのサーバがある', async () => await startClient([prerequisitesRule({ number: 1, column: 'Blocked', blockedBy: [{ number: 2 }] })]))
    const judged = await givenStep('前提 2 によって blocked と判定された Issue 1 がある', async () => judgedOf(await readIssueReadiness(client, createReadinessCache())))
    const assumed = await whenStep('前提を空に置き換えて判定をやり直す', async () => judgedOf(await judgeAssuming(client, config(), judged, () => [], createReadinessCache())))
    thenStepSync('blocked だった Issue が startable になり、前提は空になる', () => {
      expect({ before: judged.readiness?.kind, after: assumed.readiness?.kind, prerequisites: assumed.prerequisites }).toEqual({ before: 'blocked', after: 'startable', prerequisites: [] })
    })
  })
})
