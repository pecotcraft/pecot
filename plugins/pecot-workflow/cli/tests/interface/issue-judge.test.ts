/* eslint-disable unicorn/no-null -- 結果の JSON の null と比べる */
// issue_judge の振る舞いを、MCP のツールの結果で確かめる。GitHub は読まず、公式の MCP の読み取りを reads に渡す
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { ISSUE_JUDGE_TOOLS } from '../../src/commands/issue-judge.js'
import { explains } from '../_helpers/explains.js'
import { setUpProject } from '../_helpers/interface-case.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'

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
const LANE_FIELD = { id: 103, node_id: 'PVTSSF_lane', name: 'pecot-lane', data_type: 'single_select', options: [option('l1', 'cli'), option('l2', 'docs')] }

const FIELDS = { fields: { fields: [WORKFLOW_FIELD, LANE_FIELD] } }

interface CardSpec {
  readonly number: number
  readonly column: string
  readonly repository?: string
  readonly state?: string
  readonly lane?: string
  readonly isPullRequest?: boolean
}

function card(spec: Readonly<CardSpec>): Json {
  const { number, column, repository = 'acme/demo', state = 'open', lane, isPullRequest = false } = spec
  const kind = isPullRequest ? 'pull' : 'issues'
  return {
    id: 1000 + number,
    content_type: isPullRequest ? 'PullRequest' : 'Issue',
    content: { number, title: `Item ${String(number)}`, state, html_url: `https://ghes.example.com/${repository}/${kind}/${String(number)}`, repository, labels: [] },
    fields: [{ id: 101, name: 'pecot-status', value: { name: column } }, ...lane === undefined ? [] : [{ id: 103, name: 'pecot-lane', value: { name: lane } }]],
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

const TEXT_FIELDS = { fields: [WORKFLOW_FIELD, LANE_FIELD].map(field => ({ ...field, project_url: 'https://ghes.example.com/users/acme/projects/1' })), pageInfo: { hasNextPage: false } }

function issueRead(number: number): Json {
  return { issue: { number, title: `Item ${String(number)}`, state: 'open', body: TASK_BODY, html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}` } }
}

function blockedBy(issue: string, numbers: readonly number[]): Json {
  return { issue, result: { issues: numbers.map(number => ({ number, state: 'open', html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}` })) } }
}

// 7 は前提なし、8 は開いた 5 が前提、9 は前提を読まない。10 は閉じている。20 は PR。3 だけ acme/other
const CARDS = [
  card({ number: 1, column: 'Backlog', lane: 'cli' }),
  card({ number: 7, column: 'Ready', lane: 'cli' }),
  card({ number: 8, column: 'Blocked' }),
  card({ number: 9, column: 'Ready' }),
  card({ number: 10, column: 'Archived', state: 'closed' }),
  card({ number: 20, column: 'In Review', isPullRequest: true, lane: 'cli' }),
  card({ number: 3, column: 'Active', repository: 'acme/other', lane: 'docs' }),
]

const JUDGED_READS = {
  issues: [issueRead(7), issueRead(8), issueRead(5)],
  blocked_by: [blockedBy('acme/demo/7', []), blockedBy('acme/demo/8', [5])],
}

function useProject(): void {
  setUpProject({ files: { [`.pecot/config/projects/${CONFIG_FILE}`]: `${JSON.stringify(CONFIG)}\n` } })
}

async function judge(arguments_: Json): Promise<ToolOutcome> {
  return await callToolOnce(ISSUE_JUDGE_TOOLS, 'issue_judge', arguments_)
}

const SHOWN_ITEM = z.record(z.string(), z.unknown())
const SHOWN_BOARD = z.object({ items: z.array(SHOWN_ITEM) })

function itemsOf(outcome: Readonly<ToolOutcome>): readonly Json[] {
  return SHOWN_BOARD.parse(outcome.structured['board']).items
}

describe('issue_judge', () => {
  it('カードと欄の読み取りを content の text の形で渡すと、structuredContent の形と同じ board・lanes・mismatches を返す', async () => {
    await explains('`reads.items` の各ページと `reads.fields` を `content` の text の形で渡した場合のテストです。`board`・`lanes`・`mismatches` が `structuredContent` の形と同じになり、最後のページの続きも読むことを確認します。')
    givenStepSync('プロジェクトの設定がある', () => {
      useProject()
    })
    const structured = await whenStep('structuredContent の形の読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [page(CARDS.slice(0, 3), true), page(CARDS.slice(3))], fields: FIELDS, ...JUDGED_READS } }))
    const text = await whenStep('content の text の形の読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [textPage(CARDS.slice(0, 3), true), textPage(CARDS.slice(3))], fields: TEXT_FIELDS, ...JUDGED_READS } }))
    const more = await whenStep('最後のページに続きのある text の形の読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [textPage(CARDS.slice(0, 2), true)], fields: TEXT_FIELDS } }))
    await thenStep('2 つの形の結果が同じで、最後のページに続きがある旨の warning が返る', () => {
      expect(text.isError).toBe(false)
      expect(text.structured).toEqual(structured.structured)
      expect(itemsOf(text).map(item => item['id'])).toEqual([1001, 1007, 1008, 1009, 1020, 1003])
      expect(more.structured['warnings']).toEqual(['the last page in reads.items has more pages: the board shows only the items read so far'])
    })
  })

  it('前提の Issue の読み取りが reads に無いと、判定できないことを返す', async () => {
    await explains('`issue_judge` が、前提の Issue の読み取りが無いカードと、`reads.blocked_by` の `issue` の形が誤っている項目を処理した結果のテストです。判定は `unknown` になり、足りない読み取りが理由に入り、誤った項目は `warnings` に入ることを確認します。')
    givenStepSync('プロジェクトの設定がある', () => {
      useProject()
    })
    const outcome = await whenStep('前提の Issue の読み取りを省き、形の誤った項目を足して issue_judge を呼ぶ', () => judge({ reads: { items: [page(CARDS)], fields: FIELDS, issues: [issueRead(8)], blocked_by: [blockedBy('acme/demo/8', [5]), blockedBy('demo', [])] } }))
    await thenStep('判定が unknown になり、誤った項目が warnings に入る', () => {
      const blocked = itemsOf(outcome).find(item => item['id'] === 1008)
      expect(blocked?.['readiness']).toMatchObject({ kind: 'unknown', stackOn: null, reason: null })
      expect(outcome.structured['warnings']).toEqual(['reads.blocked_by[1].issue: demo is not owner/repo/N'])
    })
  })

  it('ボードに pecot-status の欄が無いと、空の一覧と warning を返す', async () => {
    await explains('`issue_judge` に、欄が 1 つも無いボードの読み取りを渡した場合のテストです。カードの一覧とレーンが空になり、`pecot-status` の欄が無い旨の文を `warnings` に返すことを確認します。')
    givenStepSync('プロジェクトの設定がある', () => {
      useProject()
    })
    const outcome = await whenStep('欄の無いボードの読み取りで issue_judge を呼ぶ', () => judge({ reads: { items: [page(CARDS)], fields: { fields: { fields: [] } } } }))
    await thenStep('一覧とレーンが空で、warning が返る', () => {
      expect(itemsOf(outcome)).toEqual([])
      expect(outcome.structured['lanes']).toEqual([])
      expect(outcome.structured['warnings']).toEqual(['the board has no pecot-status field: the items have no column'])
    })
  })
})
