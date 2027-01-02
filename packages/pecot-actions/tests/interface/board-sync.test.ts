/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- サーバのテストダブルの応答は readonly にしない */
/* eslint-disable unicorn/no-null -- サーバのテストダブルの応答に JSON の null を使う */
// board-sync の action を、inputs を置いてプロセス内で呼んで確かめる。GitHub はサーバのテストダブルにする。
import { rmSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { main } from '../../src/board-sync.js'
import { useIsolatedEnvironment } from '../../../../libs/workflow-core/tests/_helpers/environment.js'
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { prerequisitesRule } from '../../../../libs/workflow-core/tests/_helpers/prerequisites.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { notStopped, runLimitedAtEach } from '../_helpers/rate-limit-case.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { runActionCase, setUpProject, startGithub } from '../_helpers/action-case.js'
import type { ActionResult, ProjectFixture, RunningGithub } from '../_helpers/action-case.js'
import { graphqlRule, remainingRequests, requestLabels, restRule, STALE_OPTION_TEXT, staleOptionUpdate } from '../_helpers/github-rules.js'

testFeature('PA-ACTION-BOARD_SYNC')

useIsolatedEnvironment()

type Json = Record<string, unknown>
type Inputs = Readonly<Record<string, string | undefined>>

const HOST = 'github.com'
const FULL_WORKFLOW = { backlog: 'o1', blocked: 'ob', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' }
const STATUS = { id: 'PVTSSF_status', options: { todo: 'st1', in_progress: 'st2', done: 'st3', needs_attention: 'st4' } }
const PROJECTS_DIRECTORY = '.pecot/config/projects'
const CONFIG_NAME = `${HOST}_acme_board_acme`
const SECOND_NAME = `${HOST}_acme_other_acme`
const NO_ACTIVE = 'error: no active project\n  call project_activate with project: <PROJECT>\n'
const UNSUPPORTED = 'warning: this GitHub Enterprise Server does not support issue dependencies (blockedBy); no column is moved\n'
const notStarted = { number: 9 }

const DEFAULT_REPOSITORIES: readonly Json[] = [{ owner: 'acme', name: 'demo', develop_branch: 'main' }]

// Blocked と Status の値を持つ設定
function boardConfig(workflowOptions: Record<string, string> = FULL_WORKFLOW): Json {
  const repositories = DEFAULT_REPOSITORIES
  const fields = { workflow: { id: 'PVTSSF_workflow', options: workflowOptions }, status: STATUS }
  return { host: HOST, owner: 'acme', project: { number: 1, id: 'PVT_1', board_url: `https://${HOST}/users/acme/projects/1`, fields }, repositories }
}

const contentOf = (config: Json): string => `${JSON.stringify(config, undefined, 2)}\n`

interface ItemExtra {
  readonly blockedBy?: number
  readonly repository?: string
  readonly title?: string
  readonly isPullRequest?: boolean
  readonly updatedAt?: string
  readonly state?: string
  readonly field?: string
  /**
  進行の欄のほかに値を持つ単一選択のフィールドの名前
  */
  readonly others?: readonly string[]
}

// 一覧の応答に載る、着手の判定の軽い入力
function item(id: string, number: number, workflow: string, extra: ItemExtra = {}): Json {
  const { repository = 'demo' } = extra
  const progress = extra.blockedBy === undefined ? {} : { issueType: null, subIssues: { totalCount: 0 }, parent: null, blockedBy: { totalCount: extra.blockedBy } }
  return {
    id,
    updatedAt: extra.updatedAt ?? '2026-01-02T03:04:05Z',
    fieldValues: { nodes: [{ field: { id: 'PVTSSF_workflow', name: extra.field ?? 'pecot-status' }, name: workflow }, ...(extra.others ?? []).map(name => ({ field: { id: `F_${name}`, name }, name: 'High' }))] },
    content: { id: `I_${String(number)}`, number, title: extra.title ?? `課題${String(number)}`, state: extra.state ?? 'OPEN', url: `https://${HOST}/acme/${repository}/${extra.isPullRequest === true ? 'pull' : 'issues'}/${String(number)}`, labels: { nodes: [] }, repository: { owner: { login: 'acme' }, name: repository }, ...progress },
  }
}

const RESET = 1_800_000_000
const board = (...nodes: Json[]): ResponseRule => graphqlRule('ListProjectItems', { node: { items: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } })
const write = (itemId: string, optionId: string): ResponseRule => graphqlRule('UpdateProjectItemField', { updateProjectV2ItemFieldValue: { projectV2Item: { id: itemId } } }, { itemId, optionId })
// 500 は再送の対象なので、再送しないエラーにする
const FORBIDDEN = { status: 200, body: { errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] } }
const failedWrite = (optionId: string): ResponseRule => ({ match: { operation: 'UpdateProjectItemField', variables: { itemId: 'PVTI_1', optionId } }, respond: FORBIDDEN, times: 1 })
const rateLimit = (used: number, reset = RESET): ResponseRule => restRule('GET', '/rate_limit', 200, { resources: { graphql: { limit: 5000, used, remaining: 5000 - used, reset } } })
// 実行の前に、残りの確認と点数の記録の 2 回読み取る
const rateLimitBefore = (used: number): ResponseRule => ({ ...rateLimit(used), times: 2 })
const RATE_NOTE = 'count: GraphQL points used: 30\ncount: GraphQL points remaining: 4870\n'
const NO_POINTS_USED = 'count: GraphQL points used: 0\ncount: GraphQL points remaining: 4900\n'
const FORBIDDEN_TEXT = 'GraphQL query error: {\'type\': \'FORBIDDEN\', \'message\': \'Resource not accessible by integration\'}'

interface SyncRun extends ActionResult {
  readonly github: RunningGithub
}

/**
設定を置き、サーバのテストダブルを始めて action を呼ぶ。config が false なら設定を置かない
*/
async function sync(rules: ResponseRule[], inputs: Inputs = {}, config: Json | false = boardConfig(), files: Readonly<Record<string, string>> = {}): Promise<SyncRun> {
  givenStepSync('プロジェクトの設定を持つ一時のリポを作成する', () => {
    const project = setUpProject({ files: config === false ? files : { [`${PROJECTS_DIRECTORY}/${CONFIG_NAME}.json`]: contentOf(config), ...files } })
    if (config === false) removeDefaultConfig(project, files)
  })
  const github = await givenStep('ボードと点数の応答を返す GitHub のテストダブルを起動する', async () => await startGithub(rules))
  const result = await whenStep('board-sync の action を呼び出す', async () => await runActionCase(main, { token: 'dummy-token', ...inputs }))
  return { ...result, github }
}

// setUpProject が置いた設定を消す。files が同じパスに置いたときは残す
function removeDefaultConfig(project: Readonly<ProjectFixture>, files: Readonly<Record<string, string>>): void {
  const relative = `${PROJECTS_DIRECTORY}/${project.configFile}`
  if (!Object.hasOwn(files, relative)) rmSync(path.join(project.root, relative))
}

const writes = (run: Readonly<SyncRun>): string[] => requestLabels(run.github.requests()).filter(label => label === 'UpdateProjectItemField')

// Blocked の #4 を Ready へ動かす 1 回分の応答
const blockedToReadyRules = (): ResponseRule[] => [rateLimitBefore(100), board(item('PVTI_4', 4, 'Blocked')), prerequisitesRule({ number: 4 }), write('PVTI_4', 'o3'), rateLimit(130)]

describe('board sync', () => {
  it('進行の欄が旧い名前のボードでも、同じ Issue を動かし、旧い名前の警告と project_check の案内を出す', async () => {
    await explains('`board-sync` の action のテストです。進行の欄が旧い名前（`pecot-workflow-acme`）のボードでも同じ Issue を移動し、旧い名前の警告と `project_check` の案内を出力することを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_4', 4, 'Blocked', { field: 'pecot-workflow-acme' })), prerequisitesRule({ number: 4 }), write('PVTI_4', 'o3'), rateLimit(130)])
    await thenStep('旧い名前の警告と project_check の案内と moved の行を標準エラーに出す', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`warning: this board uses the old field name pecot-workflow-acme\n  call project_check with owner: "acme", project: 1 and apply the changes it asks for with the project-fields operation of github-ops, then project_activate with project: "1", owner: "acme", host: "github.com" to read the board into the project config\nmoved: #4 Blocked -> Ready (startable)\n${RATE_NOTE}`)
    })
  })

  it('Item の値に pecot-priority・pecot-size が残るボードでは、同じ Issue を動かし、残った名前と project_check の案内を出す', async () => {
    await explains('`board-sync` の action のテストです。Item の値に `pecot-priority` と `pecot-size` が残るボードでも Issue を移動し、残った名前と `project_check` の案内を出力することを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_4', 4, 'Blocked', { others: ['pecot-priority'] }), item('PVTI_5', 5, 'Archived', { state: 'CLOSED', others: ['pecot-size', 'pecot-priority'] })), prerequisitesRule({ number: 4 }), write('PVTI_4', 'o3'), rateLimit(130)])
    await thenStep('残った欄の警告と project_check の案内と moved の行を標準エラーに出す', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`warning: this board still has fields pecot does not use: pecot-priority, pecot-size\n  call project_check with owner: "acme", project: 1 and apply the changes it asks for with the project-fields operation of github-ops, then project_activate with project: "1", owner: "acme", host: "github.com" to read the board into the project config\nmoved: #4 Blocked -> Ready (startable)\n${RATE_NOTE}`)
    })
  })

  it('旧い名前の欄と pecot-priority・pecot-size が残るボードでは、1 つの warning で project_check を案内する', async () => {
    await explains('`board-sync` の action のテストです。旧い名前の欄と使わないフィールドの両方が残るボードの場合に、1 つの warning にまとめて `project_check` を案内することを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_4', 4, 'Blocked', { field: 'pecot-workflow-acme', others: ['pecot-size', 'pecot-priority'] })), prerequisitesRule({ number: 4 }), write('PVTI_4', 'o3'), rateLimit(130)])
    await thenStep('旧い名前と残った欄をまとめた 1 つの警告と project_check の案内を標準エラーに出す', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`warning: this board uses the old field name pecot-workflow-acme and still has fields pecot does not use: pecot-priority, pecot-size\n  call project_check with owner: "acme", project: 1 and apply the changes it asks for with the project-fields operation of github-ops, then project_activate with project: "1", owner: "acme", host: "github.com" to read the board into the project config\nmoved: #4 Blocked -> Ready (startable)\n${RATE_NOTE}`)
    })
  })

  it('Backlog と Pending の Issue は、前提を読まず、動かさない', async () => {
    await explains('`board-sync` の action のテストです。Backlog と Pending の Issue は、前提を読み込まず、移動もしないことを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_7', 7, 'Backlog'), item('PVTI_8', 8, 'Pending')), rateLimit(130)])
    await thenStep('点数の行だけを出し、前提を読まず、書き込まない', () => {
      expect(result.stderr).toBe(RATE_NOTE)
      expect(requestLabels(result.github.requests())).not.toContain('GetIssuePrerequisites')
      expect(writes(result)).toEqual([])
    })
  })

  it('列の書き込みが成功し札の書き込みだけ失敗すると、move の行の後に warning を出し、終了コード 1 で終わる', async () => {
    await explains('`board-sync` の action のテストです。列の書き込みが成功し、Status の書き込みだけが失敗した場合に、`moved` の行の後に warning を出力し、step を失敗にすることを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_1', 1, 'Ready')), prerequisitesRule({ number: 1, blockedBy: [{ number: 5, state: 'CLOSED' }] }), write('PVTI_1', 'ob'), failedWrite('st4'), rateLimit(130)])
    await thenStep('終了コード 1 で、moved の行の後に warning と error の行を出す', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe(`moved: #1 Ready -> Blocked (blocked by #5 (closed without merge: #5))\nwarning: could not move #1: ${FORBIDDEN_TEXT}\n${RATE_NOTE}error: could not write 1 Issue to the board\n`)
      expect(writes(result)).toHaveLength(2)
    })
  })

  it('選択肢の ID が古くて 2 件の書き込みに失敗すると、warning を 2 行と ID を読み直す案内を 1 回出し、終了コード 1 で終わる', async () => {
    await explains('`board-sync` の action のテストです。選択肢の ID が古く、2 件の書き込みが失敗した場合に、warning を 2 行と ID を読み直す案内を 1 回だけ出力することを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_1', 1, 'Ready'), item('PVTI_3', 3, 'Ready')), prerequisitesRule({ number: 1, blockedBy: [notStarted] }), prerequisitesRule({ number: 3, blockedBy: [notStarted] }), staleOptionUpdate(2), rateLimit(130)])
    await thenStep('終了コード 1 で、warning を 2 行と ID を読み直す案内を 1 回と error の行を出す', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe([
        `warning: could not move #1: ${STALE_OPTION_TEXT}`,
        `  hint: if the board options were recreated, call project_activate with project: "${CONFIG_NAME}" to read their IDs again`,
        `warning: could not move #3: ${STALE_OPTION_TEXT}`,
        `${RATE_NOTE}error: could not write 2 Issues to the board`,
        '',
      ].join('\n'))
      expect(writes(result)).toHaveLength(2)
    })
  })

  it('一覧で前提が 0 件の Ready の Issue だけ、前提を個別に読まない', async () => {
    await explains('`board-sync` の action のテストです。一覧の応答で前提が 0 件と分かる Ready の Issue だけは、前提を個別に読み込まないことを確認します。')
    const result = await sync([rateLimitBefore(100), board(item('PVTI_1', 1, 'Ready', { blockedBy: 0 }), item('PVTI_4', 4, 'Blocked', { blockedBy: 0 }), item('PVTI_2', 2, 'Active', { blockedBy: 0 })), prerequisitesRule({ number: 4 }), prerequisitesRule({ number: 2, branch: 'feat/2' }), write('PVTI_4', 'o3'), rateLimit(130)])
    await thenStep('moved の行を出し、前提を個別に読むのは 2 件だけにする', () => {
      expect(result.stderr).toBe(`moved: #4 Blocked -> Ready (startable)\n${RATE_NOTE}`)
      expect(requestLabels(result.github.requests()).filter(label => label === 'GetIssuePrerequisites')).toHaveLength(2)
    })
  })

  it('動かす先の値がボードに無いと、動かさず、warning を 1 回出す', async () => {
    await explains('`board-sync` の action のテストです。進行の欄に `Blocked` の選択肢が存在しない場合に、Issue を移動せず、warning を 1 回だけ出力することを確認します。')
    const withoutBlocked = Object.fromEntries(Object.entries(FULL_WORKFLOW).filter(([name]) => name !== 'blocked'))
    const result = await sync([rateLimitBefore(100), board(item('PVTI_1', 1, 'Ready'), item('PVTI_3', 3, 'Ready')), prerequisitesRule({ number: 1, blockedBy: [notStarted] }), prerequisitesRule({ number: 3, blockedBy: [notStarted] }), rateLimit(130)], {}, boardConfig(withoutBlocked))
    await thenStep('終了コード 0 で、warning を 1 回出し、書き込まない', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`warning: the board has no option Blocked; add it with project_check and apply the changes it asks for with the project-fields operation of github-ops, then project_activate to read the board into the project config\n${RATE_NOTE}`)
      expect(writes(result)).toEqual([])
    })
  })

  it('Issue の依存関係に対応しない GHES では、warning を 1 回出し、終了コード 0 で終わる', async () => {
    await explains('`board-sync` の action のテストです。Issue の依存関係（`blockedBy`）に対応しない GitHub Enterprise Server の場合に、warning を 1 回だけ出力し、何も移動せずに成功することを確認します。')
    const unsupported: ResponseRule = { match: { operation: 'GetIssuePrerequisites' }, respond: { status: 200, body: { errors: [{ message: 'Field \'blockedBy\' doesn\'t exist on type \'Issue\'' }] } }, times: 1 }
    const result = await sync([rateLimitBefore(100), board(item('PVTI_1', 1, 'Ready')), unsupported, rateLimit(100)])
    await thenStep('終了コード 0 で、依存関係に対応しない warning を出し、書き込まない', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`${UNSUPPORTED}${NO_POINTS_USED}`)
      expect(writes(result)).toEqual([])
    })
  })

  it('一覧の新しいクエリがスキーマの失敗になると、古いクエリで読み直し、前提を読まずに終了コード 0 で終わる', async () => {
    await explains('`board-sync` の action のテストです。一覧の新しいクエリがスキーマのエラーで拒否された場合に、古いクエリで読み直し、前提は読み込まずに成功することを確認します。')
    const rejected: ResponseRule = { match: { operation: 'ListProjectItems' }, respond: { status: 200, body: { errors: [{ message: 'Field \'blockedBy\' doesn\'t exist on type \'Issue\'' }] } }, times: 1 }
    const legacy = graphqlRule('ListProjectItemsLegacy', { node: { items: { nodes: [item('PVTI_1', 1, 'Ready')], pageInfo: { hasNextPage: false, endCursor: null } } } })
    const result = await sync([rateLimitBefore(100), rejected, legacy, rateLimit(100)])
    await thenStep('終了コード 0 で、依存関係に対応しない warning を出し、前提を読まない', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe(`${UNSUPPORTED}${NO_POINTS_USED}`)
      expect(requestLabels(result.github.requests())).not.toContain('GetIssuePrerequisites')
    })
  })

  it('点数の使用量と残りを、実行の前後の差で、count の行で出す', async () => {
    await explains('`board-sync` の action のテストです。GraphQL の点数について、実行の前後の差から使用量と残りを `count` の行として出力することを確認します。')
    const result = await sync([rateLimitBefore(100), board(), rateLimit(130)])
    await thenStep('点数の使用量と残りの count の行を標準エラーに出す', () => {
      expect(result.stderr).toBe(RATE_NOTE)
    })
  })

  it('点数の差が負なら、使用量の行を省く', async () => {
    await explains('`board-sync` の action のテストです。GraphQL の点数の差が負の値の場合に、使用量の行を省き、残りの行だけを出力することを確認します。')
    const result = await sync([rateLimitBefore(4990), board(), rateLimit(10)])
    await thenStep('残りの行だけを標準エラーに出す', () => {
      expect(result.stderr).toBe('count: GraphQL points remaining: 4990\n')
    })
  })

  it('点数の窓が実行の途中で切り替わると、差が正でも使用量の行を省く', async () => {
    await explains('`board-sync` の action のテストです。GraphQL の点数の窓が実行の途中で切り替わった場合に、差が正の値でも使用量の行を省くことを確認します。')
    const result = await sync([rateLimitBefore(100), board(), rateLimit(130, RESET + 3600)])
    await thenStep('残りの行だけを標準エラーに出す', () => {
      expect(result.stderr).toBe('count: GraphQL points remaining: 4870\n')
    })
  })

  it('点数を読めなくても、その行を省いて続ける', async () => {
    await explains('`board-sync` の action のテストです。GraphQL の点数の取得が失敗した場合に、点数の行を省いて処理を続けることを確認します。')
    const missing: ResponseRule = { match: { method: 'GET', path: '/rate_limit' }, respond: { status: 404, body: { message: 'Not Found' } }, times: 3 }
    const result = await sync([missing, board(item('PVTI_4', 4, 'Blocked')), prerequisitesRule({ number: 4 }), write('PVTI_4', 'o3')])
    await thenStep('終了コード 0 で、点数の行を省いた moved の行を標準エラーに出す', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe('moved: #4 Blocked -> Ready (startable)\n')
    })
  })

  it('レート制限が無効の GitHub Enterprise Server でも、同期を続ける', async () => {
    await explains('`board-sync` の action のテストです。レート制限が無効の GitHub Enterprise Server が `GET /rate_limit` に 404 を返す場合に、レート制限のエラーと判定せず、同期を続けることを確認します。')
    const disabled: ResponseRule = { match: { method: 'GET', path: '/rate_limit' }, respond: { status: 404, body: { message: 'Rate limiting is not enabled.' } }, times: 3 }
    const result = await sync([disabled, board(item('PVTI_4', 4, 'Blocked')), prerequisitesRule({ number: 4 }), write('PVTI_4', 'o3')])
    await thenStep('終了コード 0 で、点数の行を省いた moved の行を標準エラーに出す', () => {
      expect(result.code).toBe(0)
      expect(result.stderr).toBe('moved: #4 Blocked -> Ready (startable)\n')
    })
  })

  it('ボードの取得で GitHub API がエラーを返すと、点数の行を出し、終了コード 1 で終わる', async () => {
    await explains('`board-sync` の action のテストです。ボードの取得で GitHub API がエラーを返した場合に、点数の行とエラーを出力し、step を失敗にすることを確認します。')
    const result = await sync([rateLimitBefore(100), { match: { operation: 'ListProjectItems' }, respond: FORBIDDEN, times: 1 }, rateLimit(101)])
    await thenStep('終了コード 1 で、点数の行と error の行を標準エラーに出す', () => {
      expect(result.code).toBe(1)
      expect(result.stdout).toBe('')
      expect(result.stderr).toBe(`count: GraphQL points used: 1\ncount: GraphQL points remaining: 4899\nerror: could not read project board: ${FORBIDDEN_TEXT}\n`)
    })
  })

  describe('設定の解決', () => {
    const second = `${PROJECTS_DIRECTORY}/${SECOND_NAME}.json`

    it('設定が 2 つ以上で project が無いと、project を求めて終了コード 1 で止まる', async () => {
      await explains('`board-sync` の action のテストです。設定が 2 つ以上あり、input の `project` が無い場合に、GitHub を読まず、使える設定の名前を示して step を失敗にすることを確認します。')
      const result = await sync([], {}, boardConfig(), { [second]: contentOf(boardConfig()) })
      await thenStep('終了コード 1 で、project を求める error の行を出し、GitHub へ要求を送らない', () => {
        expect(result.code).toBe(1)
        expect(result.stdout).toBe('')
        expect(result.stderr).toBe(`error: no active project, and 2 project configs exist\n  choose one with project: <NAME>\n  available: ${CONFIG_NAME}, ${SECOND_NAME}\n`)
        expect(result.github.requests()).toEqual([])
      })
    })

    it.for([SECOND_NAME, `${SECOND_NAME}.json`])('project で設定名 %s を渡すと、設定が 2 つ以上あっても、その設定を使う', async (name) => {
      await explains('`board-sync` の action のテストです。input の `project` に設定名を渡した場合に、設定が 2 つ以上あっても、指定した設定を使うことを確認します。')
      const result = await sync(blockedToReadyRules(), { project: name }, boardConfig({ ...FULL_WORKFLOW, ready: 'o3_first' }), { [second]: contentOf(boardConfig()) })
      await thenStep('指定した設定で動いた moved の行を標準エラーに出す', () => {
        expect(result.stderr).toBe(`moved: #4 Blocked -> Ready (startable)\n${RATE_NOTE}`)
      })
    })

    it.for(['nothing', '../x'])('project の設定 %j が無いと、使える設定の名前を出して終了コード 1 で終わる', async (name) => {
      await explains('`board-sync` の action のテストです。input の `project` に存在しない設定名を渡した場合に、使える設定の名前を出力し、step を失敗にすることを確認します。')
      const result = await sync([], { project: name })
      await thenStep('終了コード 1 で、使える設定の名前を出し、GitHub へ要求を送らない', () => {
        expect(result.code).toBe(1)
        expect(result.stderr).toBe(`error: project config not found: ${name}\n  available: ${CONFIG_NAME}\n`)
        expect(result.github.requests()).toEqual([])
      })
    })

    it('設定がまったく無いと、アクティブなプロジェクトが無いと出して終了コード 1 で終わる', async () => {
      await explains('`board-sync` の action のテストです。設定がまったく存在しない場合に、アクティブなプロジェクトが存在しないことを示すエラーを出力し、step を失敗にすることを確認します。')
      const result = await sync([], {}, false)
      await thenStep('終了コード 1 で、アクティブなプロジェクトが無いと標準エラーに出す', () => {
        expect(result.code).toBe(1)
        expect(result.stderr).toBe(NO_ACTIVE)
      })
    })

    it('設定の JSON が読めないと、error の行を出して終了コード 1 で終わる', async () => {
      await explains('`board-sync` の action のテストです。設定の JSON を読み取れない場合に、GitHub へ要求せず、`invalid config file` で始まるエラーを出力して step を失敗にすることを確認します。')
      const file = `${PROJECTS_DIRECTORY}/${CONFIG_NAME}.json`
      const result = await sync([], {}, false, { [file]: '{ broken' })
      await thenStep('終了コード 1 で、設定のファイルの名前を含む error の行を出し、GitHub へ要求を送らない', () => {
        expect(result.code).toBe(1)
        expect(result.stdout).toBe('')
        expect(result.stderr).toMatch(/^error: invalid config file: [^\n]+\n$/u)
        expect(result.stderr).toContain(file)
        expect(result.github.requests()).toEqual([])
      })
    })
  })

  it('どの要求にレート制限のエラーが返っても、次の要求を送信せずに失敗する', async () => {
    await explains('`board-sync` のレート制限のテストです。Blocked の Issue を Ready に移動する実行の要求の 1 件ずつにレート制限のエラーを返します。どの場合も、後の要求を送信せずに終了コード 1 と再実行の案内を返すことを確認します。')
    givenStepSync('プロジェクトの設定を持つ一時のリポを作成する', () => setUpProject({ files: { [`${PROJECTS_DIRECTORY}/${CONFIG_NAME}.json`]: contentOf(boardConfig()) } }))
    const runs = await whenStep('エラーを返す要求を 1 件ずつ変えて、action を呼び出す', async () => await runLimitedAtEach(blockedToReadyRules, async (each) => {
      const github = await startGithub(each)
      return { ...await runActionCase(main, { token: 'dummy-token' }), github }
    }))
    await thenStep('どの実行も、エラーの後に要求を送信せず、終了コード 1 と再実行の案内を返す', () => {
      expect(notStopped(runs)).toEqual([])
      expect(runs.length).toBeGreaterThanOrEqual(blockedToReadyRules().length)
    })
  })

  it('REST API のレート制限の残りが 0 だと、ボードを読まずに失敗し、解除の時刻を出す', async () => {
    await explains('`board-sync` のレート制限の残りの確認のテストです。GraphQL API の残りがあっても REST API の残りが 0 の場合に、ボードを読まずに、解除の時刻を出力して終了コード 1 を返すことを確認します。')
    const result = await sync([{ ...remainingRequests({ core: 0 }), times: 1 }])
    await thenStep('終了コード 1 で解除の時刻を出し、残りのほかを読まない', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toContain('error: GitHub API rate limit reached; the remaining requests were not sent; re-run this job after 2027-01-15T08:00:00Z')
      expect(requestLabels(result.github.requests())).toEqual(['GET /rate_limit'])
    })
  })
})
