/**
@module-tag component-integration
*/
/* eslint-disable unicorn/no-null -- 結果の JSON の null と比べる */
// issue_judge の振る舞いを、MCP のツールの結果で確かめる。GitHub は読まず、公式の MCP の読み取りを reads に渡す
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { setEnvironment, useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { tool } from '../../src/commands/issue-judge.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { setUpProject } from '../_helpers/interface-case.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'

testFeature('PW-MCP-ISSUE_JUDGE')

useIsolatedEnvironment()

type Json = Readonly<Record<string, unknown>>

const CONFIG_FILE = 'ghes.example.com_acme_board_acme.json'
const CONFIG = {
  host: 'ghes.example.com',
  owner: 'acme',
  project: { number: 1, id: 'PVT_1', board_url: 'https://ghes.example.com/users/acme/projects/1', fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6', blocked: 'o7' } } } },
  repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }, { owner: 'acme', name: 'other', develop_branch: 'main' }],
}

const TASK_BODY = '## Goal — 一覧画面から状態を確認できる\n\n利用者が一覧画面で各項目の状態を確認できる。\n'

function option(id: string, name: string): Json {
  return { id, name: { raw: name, html: name } }
}

const WORKFLOW_FIELD = { id: 101, node_id: 'PVTSSF_workflow', name: 'pecot-status', data_type: 'single_select', options: [
  option('o1', 'Backlog'), option('o2', 'Pending'), option('o3', 'Ready'), option('o4', 'Active'), option('o5', 'In Review'), option('o6', 'Archived'), option('o7', 'Blocked'),
] }

const FIELDS = { fields: { fields: [WORKFLOW_FIELD] } }

interface CardSpec {
  readonly number: number
  readonly column: string
  readonly repository?: string
  readonly state?: string
  readonly title?: string
  readonly isPullRequest?: boolean
}

function card(spec: Readonly<CardSpec>): Json {
  const { number, column, repository = 'acme/demo', state = 'open', title = `Item ${String(number)}`, isPullRequest = false } = spec
  const kind = isPullRequest ? 'pull' : 'issues'
  return {
    id: 1000 + number,
    content_type: isPullRequest ? 'PullRequest' : 'Issue',
    content: { number, title, state, html_url: `https://ghes.example.com/${repository}/${kind}/${String(number)}`, repository, labels: [] },
    fields: [{ id: 101, name: 'pecot-status', value: { name: column } }],
    updated_at: '2026-11-01T00:00:00Z',
  }
}

function page(cards: readonly Json[], hasNextPage = false): Json {
  return { items: { items: cards, pageInfo: { hasNextPage } } }
}

// list_project_items・list_project_fields の content の text の形。一覧と pageInfo が最上位に並ぶ
function textPage(cards: readonly Json[], hasNextPage = false): Json {
  return { items: cards, pageInfo: { hasNextPage } }
}

const TEXT_FIELDS = { fields: [{ ...WORKFLOW_FIELD, project_url: 'https://ghes.example.com/users/acme/projects/1' }], pageInfo: { hasNextPage: false } }

function issueRead(number: number): Json {
  return { issue: { number, title: `Item ${String(number)}`, state: 'open', body: TASK_BODY, html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}` } }
}

function blockedBy(issue: string, numbers: readonly number[]): Json {
  return { issue, result: { issues: numbers.map(number => ({ number, state: 'open', html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}` })) } }
}

// 7 は前提なし、8 は開いた 5 が前提、9 は前提の一覧を読まない。3 だけ acme/other。ほかは判定の対象外
const CARDS = [
  card({ number: 1, column: 'Backlog' }),
  card({ number: 7, column: 'Ready' }),
  card({ number: 8, column: 'Blocked' }),
  card({ number: 9, column: 'Ready' }),
  card({ number: 10, column: 'Ready', state: 'closed' }),
  card({ number: 11, column: 'Ready', title: '[Tracker] 依存の更新' }),
  card({ number: 20, column: 'Ready', isPullRequest: true }),
  card({ number: 3, column: 'Blocked', repository: 'acme/other' }),
]

const JUDGED_READS = {
  issues: [issueRead(7), issueRead(8), issueRead(5)],
  blocked_by: [blockedBy('acme/demo/7', []), blockedBy('acme/demo/8', [5])],
}

function useProject(): void {
  setUpProject({ files: { [`.pecot/config/projects/${CONFIG_FILE}`]: `${JSON.stringify(CONFIG)}\n` } })
}

async function judge(arguments_: Json): Promise<ToolOutcome> {
  return await callToolOnce([tool], 'issue_judge', arguments_)
}

const READINESS = z.record(z.string(), z.unknown())
const JUDGED_ISSUE = z.looseObject({ number: z.number(), repository: z.string(), readiness: READINESS })
const JUDGED = z.object({ issues: z.array(JUDGED_ISSUE) })

function issuesOf(outcome: Readonly<ToolOutcome>): z.infer<typeof JUDGED>['issues'] {
  return JUDGED.parse(outcome.structured).issues
}

describe('issue_judge', () => {
  it('Ready と Blocked の列に、閉じた Issue・Tracker・PR があると、開いた Task の判定だけを返す', async () => {
    await explains('`issue_judge` が判定する Issue の範囲のテストです。閉じた Issue・Tracker・PR・ほかの列の Issue の判定を返さず、別のリポジトリの Issue の判定には、そのリポジトリの名前と URL を付けることを確認します。')
    givenStepSync('プロジェクトの設定がある', () => {
      useProject()
    })
    const outcome = await whenStep('ボードの全カードの読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [page(CARDS)], fields: FIELDS, ...JUDGED_READS } }))
    await thenStep('開いた Task の判定だけが、番号・リポジトリ・題・URL と一緒に返る', () => {
      const issues = issuesOf(outcome)
      expect(issues.map(issue => [issue.number, issue.readiness['kind']])).toEqual([[7, 'startable'], [8, 'blocked'], [9, 'unknown'], [3, 'unknown']])
      expect(issues.at(-1)).toMatchObject({ repository: 'acme/other', title: 'Item 3', url: 'https://ghes.example.com/acme/other/issues/3' })
    })
  })

  it('カードと欄の読み取りを content の text の形で渡すと、structuredContent の形と同じ判定を返す', async () => {
    await explains('`reads.items` の各ページと `reads.fields` を `content` の text の形で渡した場合のテストです。判定が `structuredContent` の形と同じになり、最後のページの続きも読むことを確認します。')
    givenStepSync('プロジェクトの設定がある', () => {
      useProject()
    })
    const structured = await whenStep('structuredContent の形の読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [page(CARDS.slice(0, 3), true), page(CARDS.slice(3))], fields: FIELDS, ...JUDGED_READS } }))
    const text = await whenStep('content の text の形の読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [textPage(CARDS.slice(0, 3), true), textPage(CARDS.slice(3))], fields: TEXT_FIELDS, ...JUDGED_READS } }))
    const more = await whenStep('最後のページに続きのある text の形の読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [textPage(CARDS.slice(0, 2), true)], fields: TEXT_FIELDS, ...JUDGED_READS } }))
    await thenStep('2 つの形の結果が同じで、最後のページに続きがある旨の warning が返る', () => {
      expect(text.isError).toBe(false)
      expect(text.structured).toEqual(structured.structured)
      expect(structured.structured['warnings']).toBeUndefined()
      expect(issuesOf(more).map(issue => issue.number)).toEqual([7])
      expect(more.structured['warnings']).toEqual(['the board has more pages: read the remaining pages with projects_list (method list_project_items) and pass every page in reads.items'])
    })
  })

  it('前提の一覧の項目の Issue の形が誤っていると、誤った項目を warnings に返す', async () => {
    await explains('`issue_judge` に、`reads.blocked_by` の `issue` の形が誤っている項目を渡した場合のテストです。誤った項目を `warnings` に入れ、形の正しい項目の Issue は判定することを確認します。')
    givenStepSync('プロジェクトの設定がある', () => {
      useProject()
    })
    const outcome = await whenStep('形の誤った項目を足して issue_judge を呼ぶ', () => judge({ reads: { items: [page([card({ number: 7, column: 'Ready' })])], fields: FIELDS, blocked_by: [blockedBy('acme/demo/7', []), blockedBy('demo', [])] } }))
    await thenStep('誤った項目が warnings に入り、正しい項目の Issue は判定される', () => {
      expect(issuesOf(outcome).map(issue => issue.readiness)).toEqual([{ kind: 'startable', stackOn: null, reason: null, text: 'startable' }])
      expect(outcome.structured['warnings']).toEqual(['reads.blocked_by[1].issue: demo is not owner/repo/N'])
    })
  })

  it('進行の欄の名前が変わっていると、別のボードがアクティブでも、欄の ID が一致する設定で欄を見つける', async () => {
    await explains('読み取ったボードの進行の欄を決めるテストです。欄の名前が `pecot-status` でなく、別のボードの設定がアクティブな場合も、欄の ID が一致する設定を使用して Issue を判定することを確認します。')
    givenStepSync('acme/demo のボードの設定と、アクティブな別のボードの設定がある', () => {
      const workflow = { ...CONFIG.project.fields.workflow, id: 'PVTSSF_tools' }
      const tools = { ...CONFIG, project: { ...CONFIG.project, number: 2, id: 'PVT_2', fields: { workflow } }, repositories: [{ owner: 'acme', name: 'tools', develop_branch: 'main' }] }
      setUpProject({ files: {
        [`.pecot/config/projects/${CONFIG_FILE}`]: `${JSON.stringify(CONFIG)}\n`,
        '.pecot/config/projects/tools.json': `${JSON.stringify(tools)}\n`,
        '.pecot/config/projects/.active': 'tools.json\n',
      } })
    })
    const reads = givenStepSync('進行の欄の名前が「進行」のボードの読み取りがある', () => {
      const ready = { ...card({ number: 7, column: 'Ready' }), fields: [{ id: 101, name: '進行', value: { name: 'Ready' } }] }
      return { items: [page([ready])], fields: { fields: { fields: [{ ...WORKFLOW_FIELD, name: '進行' }] } }, blocked_by: [blockedBy('acme/demo/7', [])] }
    })
    const outcome = await whenStep('issue_judge を呼ぶ', () => judge({ reads }))
    await thenStep('欄の不足の warning が無く、着手できると判定される', () => {
      expect(outcome.structured['warnings']).toBeUndefined()
      expect(issuesOf(outcome).map(issue => [issue.number, issue.readiness['kind']])).toEqual([[7, 'startable']])
    })
  })

  it('プロジェクトの設定が 1 つも無いと、kind が no-active-project の失敗を返す', async () => {
    await explains('`.pecot/config/projects/` に設定ファイルが無い場合の `issue_judge` のテストです。判定をせずに、種別 `no-active-project` の失敗を返すことを確認します。')
    givenStepSync('設定の無いプロジェクトがある', () => {
      setEnvironment({ CLAUDE_PROJECT_DIR: makeTemporaryDirectory('pecot-project-') })
    })
    const outcome = await whenStep('issue_judge を呼ぶ', () => judge({ reads: { items: [page(CARDS)], fields: FIELDS } }))
    await thenStep('no-active-project の失敗が返る', () => {
      expect(outcome.isError).toBe(true)
      expect(outcome.structured).toMatchObject({ kind: 'no-active-project' })
    })
  })
})
