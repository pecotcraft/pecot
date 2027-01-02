/**
@module-tag component-integration
*/
// issue_check の振る舞いを、MCP のツールの結果で確かめる。前後比較（FR-020）の入力は、消した issue_create・issue_check の golden の書き込みを写したもの。
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { tool } from '../../src/commands/issue-check.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { setUpProject } from '../_helpers/interface-case.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'

testFeature('PW-MCP-ISSUE_CHECK')

useIsolatedEnvironment()

const CONFIG_FILE = 'ghes.example.com_acme_board_acme.json'
const WORKFLOW_OPTIONS = { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6', blocked: 'o7' }
const CONFIG = {
  host: 'ghes.example.com',
  owner: 'acme',
  project: { number: 1, id: 'PVT_1', board_url: 'https://ghes.example.com/users/acme/projects/1', fields: { workflow: { id: 'PVTSSF_workflow', options: WORKFLOW_OPTIONS } } },
  repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
}

// golden の issue-create-ok-file・issue-create-ok-message の本文
const TASK_BODY = [
  '## Goal — 一覧画面から状態を確認できる',
  '',
  '利用者が一覧画面で各項目の状態を確認できる。',
  '',
  '## Acceptance — 一覧に状態の列が出る',
  '',
  '- 状態の列が一覧に出る — 確認: 一覧画面を開く',
  '',
].join('\n')
const FIRST_BODY = '## Goal — 先の Issue が作られる\n\n先の作業を終える。\n\n## Acceptance — 先の作業が終わる\n\n- 先の作業の成果が出る — 確認: 画面を開く\n'
const SECOND_BODY = '## Goal — 後の Issue が作られる\n\n{{issue:first}} の完了後に着手する。\n\n## Acceptance — 後の作業が終わる\n\n- 後の作業の成果が出る — 確認: 画面を開く\n'

function option(id: string, name: string): Readonly<Record<string, unknown>> {
  return { id, name: { raw: name, html: name } }
}

function boardFieldList(): readonly Readonly<Record<string, unknown>>[] {
  const workflow = { id: 101, node_id: 'PVTSSF_workflow', name: 'pecot-status', data_type: 'single_select', options: [
    option('o1', 'Backlog'), option('o2', 'Pending'), option('o3', 'Ready'), option('o4', 'Active'), option('o5', 'In Review'), option('o6', 'Archived'), option('o7', 'Blocked'),
  ] }
  const status = { id: 102, node_id: 'PVTSSF_status', name: 'Status', data_type: 'single_select', options: [option('s1', 'Todo'), option('s2', 'Needs Attention')] }
  const area = { id: 103, node_id: 'PVTSSF_area', name: 'Area', data_type: 'single_select', options: [option('a1', 'cli'), option('a2', 'docs')] }
  return [workflow, status, area]
}

function boardFields(): Readonly<Record<string, unknown>> {
  return { fields: { fields: boardFieldList() } }
}

// list_project_fields の content の text の形。欄に project_url が付き、pageInfo は最上位に並ぶ
function textBoardFields(): Readonly<Record<string, unknown>> {
  return { fields: boardFieldList().map(field => ({ ...field, project_url: 'https://ghes.example.com/users/acme/projects/1' })), pageInfo: { hasNextPage: false } }
}

const PROJECT_FIELDS = boardFields()
const SUB_ISSUES = [{ parent: 'acme/demo/3', result: { sub_issues: [{ id: 9009, number: 9, state: 'open', title: '#3-01: 先の子', html_url: 'https://ghes.example.com/acme/demo/issues/9' }] } }]
const DEMO = { owner: 'acme', repo: 'demo' }
const PARENT = { parent_owner: 'acme', parent_repo: 'demo', parent_issue_number: 3 }
const READY = [{ name: 'pecot-status', value: 'Ready' }]

// golden の issue-create-ok-file の書き込み。親 Epic acme/demo/3 の 2 番目の子
const CHILD = { kind: 'task', ...DEMO, title: '[Task] #3-02: 一覧に状態を出す', body: TASK_BODY, ...PARENT, project_fields: READY }
const CHILD_READS = { project_fields: PROJECT_FIELDS, issues: [epicRead({ sub_issues_summary: { total: 1 } })], sub_issues: SUB_ISSUES }

const PROBLEMS = z.array(z.record(z.string(), z.unknown()))

// 親 Epic acme/demo/3 を issue_read（get）で読んだ結果
function epicRead(children: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return { issue: { number: 3, title: '親 Epic', state: 'open', body: '', html_url: 'https://ghes.example.com/acme/demo/issues/3', ...children } }
}

// 親 Epic の sub-issue のうち、first 番目から last 番目までを issue_read（get_sub_issues）で読んだ 1 ページ。n 番目の題の番号は n
function subIssuePage(first: number, last: number, identify: (order: number) => Readonly<Record<string, unknown>> = order => ({ html_url: `https://ghes.example.com/acme/demo/issues/${String(100 + order)}` })): { readonly parent: string, readonly result: unknown } {
  const subIssues = Array.from({ length: last - first + 1 }, (_, index) => ({ number: 100 + first + index, state: 'open', title: `[Task] #3-${String(first + index).padStart(2, '0')}: 子`, ...identify(first + index) }))
  return { parent: 'acme/demo/3', result: { sub_issues: subIssues } }
}

// 開いた Issue を issue_read（get）で読んだ結果。pullRequest があれば、その番号の開いた PR が閉じる
function prerequisiteRead(number: number, pullRequest?: number): Readonly<Record<string, unknown>> {
  const closing = pullRequest === undefined ? {} : { closed_by_pull_requests: { references: [{ number: pullRequest, state: 'OPEN', url: `https://ghes.example.com/acme/demo/pull/${String(pullRequest)}` }] } }
  return { issue: { number, title: '[Task] 先の作業', state: 'open', body: '', html_url: `https://ghes.example.com/acme/demo/issues/${String(number)}`, ...closing } }
}

// main へ向く開いた PR を pull_request_read（get）で読んだ結果
function pullRequestRead(number: number, head: string): Readonly<Record<string, unknown>> {
  const branch = (reference: string): Readonly<Record<string, unknown>> => ({ ref: reference, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/demo' } })
  return { number, title: `PR ${String(number)}`, state: 'open', draft: false, merged: false, html_url: `https://ghes.example.com/acme/demo/pull/${String(number)}`, head: branch(head), base: branch('main') }
}

function useProject(config: Readonly<Record<string, unknown>> = CONFIG, files: Readonly<Record<string, string>> = {}): void {
  setUpProject({ files: { [`.pecot/config/projects/${CONFIG_FILE}`]: `${JSON.stringify(config)}\n`, ...files } })
}

async function check(arguments_: Readonly<Record<string, unknown>>): Promise<ToolOutcome> {
  return await callToolOnce([tool], 'issue_check', arguments_)
}

async function createOne(issue: Readonly<Record<string, unknown>>, reads: Readonly<Record<string, unknown>> = CHILD_READS): Promise<ToolOutcome> {
  return await check({ method: 'create', issues: [{ ...CHILD, ...issue }], reads })
}

function problemsOf(outcome: Readonly<ToolOutcome>): readonly Readonly<Record<string, unknown>>[] {
  expect(outcome.isError).toBe(false)
  expect(outcome.structured['problems']).not.toEqual([])
  return PROBLEMS.parse(outcome.structured['problems'])
}

function codesOf(outcome: Readonly<ToolOutcome>): readonly (readonly unknown[])[] {
  return problemsOf(outcome).map(problem => [problem['field'], problem['code']])
}

describe('issue_check', () => {
  describe('消したツールの golden の書き込み', () => {
    it('issue_create が親 Epic の子として起票した書き込みを渡すと、problem の無い結果と番号の案を返す', async () => {
      await explains('消した `issue_create` の golden（`issue-create-ok-file`）が書いた題・本文・親・列を、`issue_check` の入力に写したテストです。問題の無い結果と、番号 2 の単独の進め方を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({}))
      await thenStep('problem の無い結果と番号の案が返る', () => {
        expect(outcome).toMatchObject({ isError: false, structured: { problems: [], plan: [{ key: 'issues[0]', order: 2, blockedBy: [], approach: 'alone' }] } })
        expect(outcome.structured).not.toHaveProperty('stackableChains')
      })
    })

    it('issue_create が親 Epic の無い Issue を起票した書き込みを渡すと、problem の無い結果を返す', async () => {
      await explains('消した `issue_create` の golden（`issue-create-ok-message`）が書いた本文を、親 Epic の無い Issue として渡すテストです。問題の無い結果と、番号の無い単独の進め方を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [{ kind: 'task', ...DEMO, title: '[Task] 一覧に状態を出す', body: TASK_BODY, project_fields: READY }], reads: { project_fields: PROJECT_FIELDS } }))
      await thenStep('problem の無い結果が返る', () => {
        expect(outcome).toMatchObject({ isError: false, structured: { problems: [], plan: [{ key: 'issues[0]', blockedBy: [], approach: 'alone' }] } })
      })
    })

    it('一括の起票で後の Issue が先の Issue を前提に持つと、problem の無い結果とスタックできる並びを返す', async () => {
      await explains('消した `issue_check`・`issue_create` の golden（`issue-check-ok-files` など）の 2 件の起票を、`key` と `blocked_by` で渡すテストです。後の Issue を先の Issue にスタックする進め方と、スタックできる並びを返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', kind: 'task', ...DEMO, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY, ...PARENT, project_fields: READY },
        { key: 'second', kind: 'task', ...DEMO, title: '[Task] #3-03: 後に作る Issue', body: SECOND_BODY, ...PARENT, blocked_by: [{ issue: 'first' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] },
      ], reads: CHILD_READS }))
      await thenStep('problem の無い結果とスタックできる並びが返る', () => {
        expect(outcome.structured).toEqual({
          problems: [],
          plan: [
            { key: 'first', order: 2, blockedBy: [], approach: 'alone' },
            { key: 'second', order: 3, blockedBy: [{ issue: 'first', wait: 'stack' }], approach: 'stack', stackOn: 'first' },
          ],
          stackableChains: [['first', 'second']],
        })
        expect(outcome.text).toBe('ok')
      })
    })
  })

  describe('題と番号', () => {
    it('親 Epic の子の一覧を content の text の形で渡すと、structuredContent の形と同じ番号の重なりの problem を返す', async () => {
      await explains('`reads.sub_issues[].result` に、`get_sub_issues` の `content` の text の形（sub-issue の配列）を渡した起票のテストです。既存の子と同じ番号の題が、`structuredContent` の形と同じ `order-conflict` の問題になることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      // get_sub_issues の text の形は、REST の SubIssue の配列をそのまま JSON にしたもの
      const child = givenStepSync('親 Epic の子の読み取りの結果がある', () => ({ id: 9009, number: 9, state: 'open', title: '#3-01: 先の子', html_url: 'https://ghes.example.com/acme/demo/issues/9', url: 'https://ghes.example.com/api/v3/repos/acme/demo/issues/9' }))
      const title = givenStepSync('題の入力がある', () => ({ title: '[Task] #3-01: 一覧に状態を出す' }))
      const structured = await whenStep('issue_check を呼ぶ', () => createOne(title, { ...CHILD_READS, sub_issues: [{ parent: 'acme/demo/3', result: { method: 'get_sub_issues', sub_issues: [child] } }] }))
      const text = await whenStep('issue_check を呼ぶ（2 回目）', () => createOne(title, { ...CHILD_READS, sub_issues: [{ parent: 'acme/demo/3', result: [child] }] }))
      await thenStep('structuredContent の形と同じ番号の重なりの problem が返る', () => {
        expect(text.structured).toEqual(structured.structured)
        expect(problemsOf(text)).toEqual([expect.objectContaining({ field: 'title', code: 'order-conflict', candidates: ['[Task] #3-02: 一覧に状態を出す'] })])
      })
    })

    it('親 Epic の子の題が番号を持たないと、空き番号を付けた題を候補にして problem にする', async () => {
      await explains('親 Epic を持つ子の題に `#3-NN:` の番号が無い場合のテストです。`title-order` の問題を返し、空き番号 2 を付けた題を候補に含めることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ title: '[Task] 一覧に状態を出す' })))
      await thenStep('空き番号を付けた題を候補にした problem が返る', () => {
        expect(problems).toEqual([expect.objectContaining({ field: 'title', code: 'title-order', candidates: ['[Task] #3-02: 一覧に状態を出す'] })])
      })
    })

    it('親 Epic の子の一覧を渡さないと、issue_read の get_sub_issues で読むよう problem で案内する', async () => {
      await explains('親 Epic を持つ子の起票で、`reads.sub_issues` を渡さない場合のテストです。番号の重なりを確認できないため、`read-required` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({}, { project_fields: PROJECT_FIELDS })))
      await thenStep('issue_read の get_sub_issues で読むよう案内する problem が返る', () => {
        expect(problems).toEqual([expect.objectContaining({ field: 'reads.sub_issues', code: 'read-required' })])
      })
    })
  })

  describe('ボードの欄と列', () => {
    it('列を書かないと、置く列を候補にして problem にする', async () => {
      await explains('前提の無い task の起票で、`project_fields` に列（`pecot-status`）を書かない場合のテストです。`required` の問題を返し、`Ready` を候補に含めることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ project_fields: [] })))
      await thenStep('置く列を候補にした problem が返る', () => {
        expect(problems).toEqual([expect.objectContaining({ field: 'project_fields.pecot-status', code: 'required', candidates: ['Ready'] })])
      })
    })

    it('前提の無い task を Backlog に置くと、Ready を候補にして problem にする', async () => {
      await explains('前提の無い task の起票で、列に `Backlog` を書いた場合のテストです。`column` の問題を返し、`Ready` を候補に含めることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ project_fields: [{ name: 'pecot-status', value: 'Backlog' }] })))
      await thenStep('Ready を候補にした problem が返る', () => {
        expect(problems).toEqual([expect.objectContaining({ field: 'project_fields.pecot-status', code: 'column', candidates: ['Ready'] })])
      })
    })

    it('列を選択肢の ID で書くと、選択肢の名前に読み替えて problem の無い結果を返す', async () => {
      await explains('列の値を、選択肢の名前でなく `projects_write` に渡す選択肢の ID（`o3`）で書いた場合のテストです。名前の `Ready` に読み替え、問題の無い結果を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ project_fields: [{ id: 101, value: 'o3' }] }))
      await thenStep('選択肢の名前に読み替えて problem の無い結果が返る', () => {
        expect(outcome.structured).toMatchObject({ problems: [] })
      })
    })

    it('Status の欄を書くと、pecot が書く欄として problem にする', async () => {
      await explains('`project_fields` に、pecot が書く `Status` の欄を含めた場合のテストです。`status-field` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ project_fields: [...READY, { name: 'Status', value: 'Todo' }] }))
      await thenStep('pecot が書く欄だと伝える problem が返る', () => {
        expect(codesOf(outcome)).toEqual([['project_fields.Status', 'status-field']])
      })
    })

    it('ボードの欄の読み取りを渡さないと、projects_list で読むよう problem で案内する', async () => {
      await explains('起票で `reads.project_fields` を渡さない場合のテストです。列と欄を確認できないため、`list_project_fields` で読むよう案内する `read-required` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({}, { issues: CHILD_READS.issues, sub_issues: SUB_ISSUES }))
      await thenStep('projects_list で読むよう案内する problem が返る', () => {
        expect(codesOf(outcome)).toEqual([['reads.project_fields', 'read-required']])
      })
    })

    it('欄とカードの読み取りを content の text の形で渡すと、structuredContent の形と同じ列の problem を返す', async () => {
      await explains('`reads.project_fields` と `reads.project_items` を `content` の text の形で渡した起票のテストです。前提のカードが Pending の列にあるとき、置く列の判定が `structuredContent` の形と同じ問題になることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const card = givenStepSync('Pending の列にある前提のカードの読み取りの結果がある', () => ({ id: 3005, content: { number: 5, repository: 'acme/demo' }, fields: [{ id: 101, name: 'pecot-status', value: { name: 'Pending' } }] }))
      const issue = givenStepSync('Issue の入力がある', () => ({ blocked_by: [{ issue: 'acme/demo/5' }] }))
      const reads = givenStepSync('読み取りの結果がある', () => ({ ...CHILD_READS, issues: [...CHILD_READS.issues, prerequisiteRead(5)] }))
      const structured = await whenStep('issue_check を呼ぶ', () => createOne(issue, { ...reads, project_items: [{ items: { items: [card], pageInfo: { hasNextPage: false } } }] }))
      const text = await whenStep('issue_check を呼ぶ（2 回目）', () => createOne(issue, { ...reads, project_fields: textBoardFields(), project_items: [{ items: [card], pageInfo: { hasNextPage: false } }] }))
      await thenStep('structuredContent の形と同じ列の problem が返る', () => {
        expect(text.structured).toEqual(structured.structured)
        expect(problemsOf(text)).toEqual([expect.objectContaining({ field: 'project_fields.pecot-status', code: 'column', candidates: ['Blocked'] })])
      })
    })
  })

  describe('前提', () => {
    it('wait merge の前提に理由が無いと、reason の problem にする', async () => {
      await explains('`blocked_by` の前提に `wait: merge` を付け、`reason` を渡さない場合のテストです。`reason` が不足している問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY },
        { key: 'second', ...CHILD, title: '[Task] #3-03: 後に作る Issue', body: SECOND_BODY, blocked_by: [{ issue: 'first', wait: 'merge' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] },
      ], reads: CHILD_READS }))
      await thenStep('reason の problem が返る', () => {
        expect(problemsOf(outcome)).toContainEqual(expect.objectContaining({ issue: 'second', field: 'blocked_by[0].reason', code: 'required' }))
      })
    })

    it('wait merge の前提が本文の Waits for merge の節に無いと、書く行を候補にして problem にする', async () => {
      await explains('`wait: merge` の前提と理由を渡し、本文の末尾に `## Waits for merge` の節を書かない場合のテストです。`waits-for-merge` の問題を返し、`{{issue:first}}` と理由の行を候補に含めることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY },
        { key: 'second', ...CHILD, title: '[Task] #3-03: 後に作る Issue', body: SECOND_BODY, blocked_by: [{ issue: 'first', wait: 'merge', reason: 'スキーマが先に要る' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] },
      ], reads: CHILD_READS }))
      await thenStep('書く行を候補にした problem が返る', () => {
        expect(problemsOf(outcome)).toEqual([expect.objectContaining({ issue: 'second', field: 'body', code: 'waits-for-merge', candidates: ['- {{issue:first}}: スキーマが先に要る'] })])
      })
    })

    it('wait merge の前提を Waits for merge の節に挙げると、problem の無い結果と merge を待つ進め方を返す', async () => {
      await explains('`wait: merge` の前提と理由を、本文の末尾の `## Waits for merge` の節にも同じ理由で書いた場合のテストです。問題の無い結果と、後の Issue の進め方 `wait-merge` を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const body = givenStepSync('Issue の本文がある', () => `${SECOND_BODY}\n## Waits for merge\n\n- {{issue:first}}: スキーマが先に要る\n`)
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY },
        { key: 'second', ...CHILD, title: '[Task] #3-03: 後に作る Issue', body, blocked_by: [{ issue: 'first', wait: 'merge', reason: 'スキーマが先に要る' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] },
      ], reads: CHILD_READS }))
      await thenStep('problem の無い結果と merge を待つ進め方が返る', () => {
        expect(outcome.structured).toMatchObject({ problems: [], plan: [{ key: 'first' }, { key: 'second', blockedBy: [{ issue: 'first', wait: 'merge' }], approach: 'wait-merge' }] })
      })
    })

    it('既存の Issue を前提に持つのに、その Issue を読んでいないと、issue_read で読むよう problem で案内する', async () => {
      await explains('既存の Issue（`acme/demo/5`）を前提に持つ起票で、`reads.issues` にその Issue を渡さない場合のテストです。置く列を決められないため、`read-required` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }))
      await thenStep('issue_read で読むよう problem で案内される', () => {
        expect(codesOf(outcome)).toEqual([['reads.issues', 'read-required']])
      })
    })

    it('既存の開いた Issue を前提に持つと、Blocked に置く案を problem の無い結果で返す', async () => {
      await explains('PR の無い開いた既存の Issue（`acme/demo/5`）を前提に持つ起票で、列に `Blocked` を書いた場合のテストです。問題の無い結果を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const prerequisite = givenStepSync('前提の Issue の読み取りの結果がある', () => ({ issue: { number: 5, title: '[Task] 先の作業', state: 'open', body: '', html_url: 'https://ghes.example.com/acme/demo/issues/5' } }))
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }, { ...CHILD_READS, issues: [...CHILD_READS.issues, prerequisite] }))
      await thenStep('Blocked に置く案が problem の無い結果で返る', () => {
        expect(outcome.structured).toMatchObject({ problems: [], plan: [{ blockedBy: [{ issue: '#5', wait: 'stack' }] }] })
      })
    })

    it.for([
      { name: 'Ready', column: 'Ready' },
      { name: 'Blocked', column: 'Blocked' },
    ])('開いた PR を持つ既存の Issue を前提にし、その PR を読んでいないと、$name の列も受けて pull_request_read を案内する warning を返す', async ({ name, column }) => {
      await explains(`開いた PR を持つ既存の Issue を前提に持つ起票で、PR を \`reads.pull_requests\` に渡さず、列へ \`${name}\` を書いた場合のテストです。スタックできるかを決められないため、問題を返さず、\`pull_request_read\` の読み取りを \`warnings\` で案内することを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: column }] }, { ...CHILD_READS, issues: [...CHILD_READS.issues, prerequisiteRead(5, 11)] }))
      await thenStep('pull_request_read を案内する warning が返る', () => {
        expect(outcome.structured).toMatchObject({ problems: [] })
        expect(outcome.structured['warnings']).toEqual([expect.stringContaining('pass the result of pull_request_read (method get) for acme/demo#11 in reads.pull_requests')])
      })
    })

    it('前提の PR が開発ブランチへ向いていると、スタックできる Issue として Ready を受け、Blocked を problem にする', async () => {
      await explains('開いた PR（`main` へ向く）を持つ既存の Issue を前提にし、その PR を `reads.pull_requests` に渡した起票のテストです。スタックできると判定し、`Ready` なら問題を返さず、`Blocked` なら列の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const reads = givenStepSync('読み取りの結果がある', () => ({ ...CHILD_READS, issues: [...CHILD_READS.issues, prerequisiteRead(5, 11)], pull_requests: [pullRequestRead(11, 'feat/5')] }))
      const ready = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: 'Ready' }] }, reads))
      const blocked = await whenStep('issue_check を呼ぶ（2 回目）', () => createOne({ blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }, reads))
      await thenStep('スタックできる Issue として Ready を受けると、Blocked の problem が返る', () => {
        expect(ready.structured).toMatchObject({ problems: [] })
        expect(ready.structured).not.toHaveProperty('warnings')
        expect(problemsOf(blocked)).toEqual([expect.objectContaining({ field: 'project_fields.pecot-status', code: 'column' })])
      })
    })

    it('2 つの前提の PR が別々に開発ブランチへ向いていると、1 本にスタックできない Issue として Blocked を受け、Ready を problem にする', async () => {
      await explains('どちらも `main` へ向く別々の PR を持つ 2 つの既存の Issue を前提にした起票のテストです。1 本の並びにスタックできないと判定し、`Blocked` なら問題を返さず、`Ready` なら列の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const reads = givenStepSync('読み取りの結果がある', () => ({ ...CHILD_READS, issues: [...CHILD_READS.issues, prerequisiteRead(5, 11), prerequisiteRead(6, 12)], pull_requests: [pullRequestRead(11, 'feat/5'), pullRequestRead(12, 'feat/6')] }))
      const prerequisites = givenStepSync('前提の一覧がある', () => [{ issue: 'acme/demo/5' }, { issue: 'acme/demo/6' }])
      const blocked = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: prerequisites, project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }, reads))
      const ready = await whenStep('issue_check を呼ぶ（2 回目）', () => createOne({ blocked_by: prerequisites, project_fields: [{ name: 'pecot-status', value: 'Ready' }] }, reads))
      await thenStep('1 本にスタックできない Issue として Blocked を受けると、Ready の problem が返る', () => {
        expect(blocked.structured).toMatchObject({ problems: [] })
        expect(blocked.structured).not.toHaveProperty('warnings')
        expect(problemsOf(ready)).toEqual([expect.objectContaining({ field: 'project_fields.pecot-status', code: 'column' })])
      })
    })

    it('Epic に前提を付けると、blocked_by の problem にする', async () => {
      await explains('`kind` が `epic` の起票に `blocked_by` を渡した場合のテストです。Epic は前提を持たないため、`unexpected` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const epic = givenStepSync('Epic の入力がある', () => ({ kind: 'epic', ...DEMO, title: '[Epic] 一覧を作り直す', body: `一覧を作り直す\n`, blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: 'Backlog' }] }))
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [epic], reads: { project_fields: PROJECT_FIELDS } }))
      await thenStep('blocked_by の problem が返る', () => {
        expect(problemsOf(outcome)).toContainEqual(expect.objectContaining({ field: 'blocked_by', code: 'unexpected' }))
      })
    })
  })

  describe('起票先と用法', () => {
    it('プロジェクトに無いリポジトリへ起票すると、not-in-project の problem にする', async () => {
      await explains('プロジェクトの設定に存在しないリポジトリ（`acme/other`）へ起票する場合のテストです。`repo` の `not-in-project` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ repo: 'other' })))
      await thenStep('not-in-project の problem が返る', () => {
        expect(problems).toContainEqual(expect.objectContaining({ field: 'repo', code: 'not-in-project' }))
      })
    })

    it('起票先を渡さないと、owner と repo の problem にする', async () => {
      await explains('`owner` と `repo` を渡さない起票のテストです。起票先が不足している `required` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ owner: undefined, repo: undefined })))
      await thenStep('owner と repo の problem が返る', () => {
        expect(problems).toContainEqual(expect.objectContaining({ field: 'repo', code: 'required' }))
      })
    })

    it('reads.project_fields が公式の MCP の結果の形でないと、github-mcp-shape の失敗にする', async () => {
      await explains('`reads.project_fields` が `list_project_fields` の結果の形と異なる場合のテストです。種別 `github-mcp-shape` のツールの失敗を返し、置き場所を `detail` に含めることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({}, { ...CHILD_READS, project_fields: { fields: 'none' } }))
      await thenStep('github-mcp-shape の失敗が返る', () => {
        expect(outcome.isError).toBe(true)
        expect(outcome.structured['kind']).toBe('github-mcp-shape')
        expect(outcome.structured['detail']).toContain('reads.project_fields')
      })
    })

    it('親 Epic の番号を省いて parent_owner だけ渡すと、番号を求める problem にし、題の番号も problem にする', async () => {
      await explains('親 Epic の番号を省略し、`parent_owner` だけを渡した起票のテストです。`parent` の問題を返し、親が無いものとして題の番号の `title-order` の問題も返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ parent_repo: undefined, parent_issue_number: undefined })))
      await thenStep('番号を求める problem と、題の番号の problem が返る', () => {
        expect(problems).toEqual([
          expect.objectContaining({ field: 'parent_issue_number', code: 'parent' }),
          expect.objectContaining({ field: 'title', code: 'title-order', message: '#3-02: needs a parent Epic: give parent_issue_number, or remove it from the title' }),
        ])
      })
    })

    it('親 Epic の番号だけを渡すと、起票先のリポジトリの Epic の子として番号を確かめる', async () => {
      await explains('`parent_owner` と `parent_repo` を省略し、`parent_issue_number` だけを渡した起票のテストです。起票先の `acme/demo` の Epic の子として扱い、番号 2 の案と、問題の無い結果を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ parent_owner: undefined, parent_repo: undefined }))
      await thenStep('起票先のリポジトリの Epic の子として、番号の案が返る', () => {
        expect(outcome.structured).toMatchObject({ problems: [], plan: [{ order: 2 }] })
      })
    })

    it('親 Epic の番号と parent_owner だけを渡すと、parent_repo もそろえるよう problem にする', async () => {
      await explains('親 Epic の番号に `parent_owner` だけを加え、`parent_repo` を省略した起票のテストです。`parent_owner` と `parent_repo` は一緒に指定するため、`parent` の問題だけを返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ parent_repo: undefined }))
      await thenStep('parent の problem だけが返る', () => {
        expect(codesOf(outcome)).toEqual([['parent_issue_number', 'parent']])
      })
    })

    it('起票先と親 Epic のリポジトリを省くと、起票先の problem だけを返す', async () => {
      await explains('`owner`・`repo`・`parent_owner`・`parent_repo` を省略した起票のテストです。親 Epic のリポジトリを決められないため、起票先が不足している `required` の問題だけを返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ owner: undefined, repo: undefined, parent_owner: undefined, parent_repo: undefined }))
      await thenStep('起票先の problem だけが返る', () => {
        expect(codesOf(outcome)).toEqual([['repo', 'required']])
      })
    })

    it.for([
      { name: 'parent_repo', issue: { parent_repo: 'demo/extra' }, field: 'parent_repo', message: 'acme/demo/extra is not a repository name' },
      { name: 'owner', issue: { owner: 'acme/extra' }, field: 'repo', message: 'acme/extra/demo is not a repository name' },
    ])('$name がリポジトリ名の形でないと、その引数の value の problem にする', async ({ name, issue, field, message }) => {
      await explains(`\`${name}\` に \`/\` を含む値を渡し、\`owner/repo\` の形にならない起票のテストです。\`${field}\` の \`value\` の問題を返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne(issue)))
      await thenStep('その引数の value の problem が返る', () => {
        expect(problems).toContainEqual(expect.objectContaining({ field, code: 'value', message }))
      })
    })

    it.for([
      { name: 'aggregation_repo がある設定', aggregation: 'acme/hub', project: undefined, candidates: ['acme/hub'] },
      { name: 'project で名指しした aggregation_repo がある設定', aggregation: 'acme/hub', project: 'ghes.example.com_acme_board_acme', candidates: ['acme/hub'] },
      { name: 'aggregation_repo の無い設定', aggregation: undefined, project: undefined, candidates: undefined },
    ])('Epic の起票先を渡さないと、$name では集約先を候補にして problem にする', async ({ name, aggregation, project, candidates }) => {
      await explains(`${name}で、\`owner\` と \`repo\` を渡さずに Epic を起票するテストです。\`repo\` の \`required\` の問題を返し、集約先があればそれを候補に含めることを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject({ ...CONFIG, aggregation_repo: aggregation })
      })
      const epic = givenStepSync('Epic の入力がある', () => ({ kind: 'epic', title: '[Epic] 一覧を作り直す', body: `一覧を作り直す\n` }))
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', repo: 'acme/demo', ...project !== undefined && { project }, issues: [epic], reads: { project_fields: PROJECT_FIELDS } }))
      await thenStep('集約先を候補にした problem が返る', () => {
        const problem = problemsOf(outcome).find(candidate => candidate['field'] === 'repo')
        expect(problem).toMatchObject({ code: 'required' })
        expect(problem?.['candidates']).toEqual(candidates)
      })
    })

    it.for([
      { name: 'aggregation_repo と違うリポジトリ', aggregation: 'acme/hub', warnings: ['the Epic is written to acme/demo, not to aggregation_repo acme/hub; keep it only when the exception is intended'] },
      { name: 'aggregation_repo と同じリポジトリ', aggregation: 'acme/demo', warnings: undefined },
      { name: 'aggregation_repo と大文字・小文字だけが異なるリポジトリ', aggregation: 'Acme/Demo', warnings: undefined },
      { name: 'aggregation_repo の無い設定のリポジトリ', aggregation: undefined, warnings: undefined },
    ])('Epic を $name へ起票すると、集約先の例外にあたるときだけ warning を返す', async ({ name, aggregation, warnings }) => {
      await explains(`Epic を${name}へ起票するテストです。問題を返さず、集約先と違う場合にだけ例外を意図したかを問う \`warnings\` を返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject({ ...CONFIG, aggregation_repo: aggregation })
      })
      const epic = givenStepSync('Epic の入力がある', () => ({ kind: 'epic', ...DEMO, title: '[Epic] 一覧を作り直す', body: `一覧を作り直す\n`, project_fields: [{ name: 'pecot-status', value: 'Backlog' }] }))
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [epic], reads: { project_fields: PROJECT_FIELDS } }))
      await thenStep('集約先の例外にあたるときだけ warning が返る', () => {
        expect(outcome.structured).toMatchObject({ problems: [] })
        expect(outcome.structured['warnings']).toEqual(warnings)
      })
    })

    it('一括の Issue が別々のプロジェクトの設定に属すると、分けて確かめるよう problem にする', async () => {
      await explains('`acme/demo` と、別の設定にだけ存在する `acme/tools` の Issue を 1 回の一括で渡すテストです。`issues` の `project` の問題を返すことを確認します。')
      const tools = givenStepSync('別のプロジェクトの設定がある', () => ({ ...CONFIG, project: { ...CONFIG.project, number: 2, id: 'PVT_2' }, repositories: [{ owner: 'acme', name: 'tools', develop_branch: 'main' }] }))
      givenStepSync('プロジェクトの設定がある', () => {
        useProject(CONFIG, { '.pecot/config/projects/ghes.example.com_acme_board_tools.json': `${JSON.stringify(tools)}\n` })
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', kind: 'task', ...DEMO, title: '[Task] 先に作る Issue', body: FIRST_BODY, project_fields: READY },
        { key: 'second', kind: 'task', owner: 'acme', repo: 'tools', title: '[Task] 後に作る Issue', body: FIRST_BODY, project_fields: READY },
      ], reads: { project_fields: PROJECT_FIELDS } }))
      await thenStep('分けて確かめるよう案内する problem が返る', () => {
        expect(codesOf(outcome)).toEqual([['issues', 'project']])
      })
    })
  })

  describe('引数', () => {
    it.for([
      { name: '起票だけを受け付ける method に update', input: { method: 'update', issues: [CHILD] }, detail: 'method' },
      { name: '既存の Issue を指す issue_number', input: { method: 'create', issues: [{ ...CHILD, issue_number: 7 }] }, detail: 'issues.0: Unrecognized key: "issue_number"' },
      { name: '状態を変える state', input: { method: 'create', issues: [{ ...CHILD, state: 'closed' }] }, detail: 'issues.0: Unrecognized key: "state"' },
    ])('$name を渡すと、入力の誤りとして受け付けない', async ({ name, input, detail }) => {
      await explains(`${name}を渡した場合のテストです。既存の Issue の変更は \`issue_check\` の対象でないため、入力の誤りとして失敗することを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ ...input, reads: CHILD_READS }))
      await thenStep('入力の誤りが返る', () => {
        expect(outcome.isError).toBe(true)
        expect(outcome.text).toContain(detail)
      })
    })

    it.for([
      { name: '存在しない type', issue: { type: 'Unknown' } },
      { name: '11 人の assignees', issue: { assignees: Array.from({ length: 11 }, (_, index) => `user${String(index)}`) } },
      { name: '0 の milestone', issue: { milestone: 0 } },
      { name: '真偽値の issue_fields', issue: { issue_fields: [{ field_name: 'Approved', value: true }] } },
      { name: '選択肢に無い分類の欄の値', issue: { project_fields: [...READY, { name: 'Area', value: 'web' }] } },
      { name: 'ボードに無い欄の ID', issue: { project_fields: [...READY, { id: 999, value: 'docs' }] } },
    ])('公式の MCP が確かめる $name を渡しても、problem にしない', async ({ name, issue }) => {
      await explains(`公式の MCP が書き込みのときに確かめる${name}を渡した起票のテストです。\`issue_check\` は重ねて検証せず、問題の無い結果を返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne(issue))
      await thenStep('problem の無い結果が返る', () => {
        expect(outcome.isError).toBe(false)
        expect(outcome.structured['problems']).toEqual([])
        expect(outcome.structured).not.toHaveProperty('warnings')
      })
    })

    it('一括で Epic に親 Epic を付け、後の Issue の列を省くと、Issue の key を添えた warning と problem を返す', async () => {
      await explains('2 件の一括の起票で、先の Epic に親 Epic を渡し、後の task の列を省略するテストです。勧めない親の付け方の `warnings` と、列が不足している問題の両方に、key が付くことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', kind: 'epic', ...DEMO, title: '[Epic] 一覧を作り直す', body: `一覧を作り直す\n`, ...PARENT, project_fields: [{ name: 'pecot-status', value: 'Backlog' }] },
        { key: 'second', ...CHILD, project_fields: [] },
      ], reads: CHILD_READS }))
      await thenStep('Issue の key を添えた warning と problem が返る', () => {
        expect(outcome.structured['warnings']).toEqual(['first: giving a parent Epic to an Epic is not recommended'])
        expect(problemsOf(outcome)).toContainEqual(expect.objectContaining({ issue: 'second', field: 'project_fields.pecot-status', code: 'required' }))
      })
    })
  })

  describe('本文と題の欠け', () => {
    it('create に本文を渡さないと、body の required の problem にする', async () => {
      await explains('`method` が `create` で、空白だけの本文を渡した場合のテストです。`body` の `required` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ body: '  \n' }))
      await thenStep('body の required の problem が返る', () => {
        expect(codesOf(outcome)).toEqual([['body', 'required']])
      })
    })

    it('create に題を渡さないと、title の required の problem にする', async () => {
      await explains('題を渡さずに起票するテストです。`title` の `required` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ title: undefined })))
      await thenStep('title の required の problem が返る', () => {
        expect(problems).toEqual([expect.objectContaining({ field: 'title', code: 'required' })])
      })
    })
  })

  describe('題の番号の決め方', () => {
    it('親 Epic の子の一覧の parent が owner/repo/N の形でないと、その読み取りの problem にする', async () => {
      await explains('`reads.sub_issues` の `parent` に `owner/repo/N` の形でない値を渡した起票のテストです。その置き場所の `value` の問題を返し、親 Epic の子の一覧を読んでいない問題も返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({}, { project_fields: PROJECT_FIELDS, sub_issues: [{ parent: 'acme-demo-3', result: { sub_issues: [] } }] }))
      await thenStep('その読み取りの problem が返る', () => {
        expect(codesOf(outcome)).toEqual([['reads.sub_issues[0].parent', 'value'], ['reads.sub_issues', 'read-required']])
      })
    })

    it('一括の 2 件が同じ番号を題に書くと、番号の重なりを problem にし、番号の無い題には候補を添えない', async () => {
      await explains('同じ親 Epic の子 3 件の一括で、2 件が題に同じ番号 `#3-02` を書き、1 件が番号を書かないテストです。`order-conflict` の問題を返し、番号を決められない題の `title-order` に候補を含めないことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY },
        { key: 'second', ...CHILD, title: '[Task] #3-02: 後に作る Issue', body: FIRST_BODY },
        { key: 'third', ...CHILD, title: '[Task] 最後に作る Issue', body: FIRST_BODY },
      ], reads: CHILD_READS }))
      await thenStep('番号の重なりの problem が返り、番号の無い題には候補が添えられない', () => {
        const problems = problemsOf(outcome)
        expect(problems).toEqual([
          expect.objectContaining({ field: 'title', code: 'order-conflict', message: 'order 2 under acme/demo/3 is given to more than one Issue: first, second' }),
          expect.objectContaining({ issue: 'third', field: 'title', code: 'title-order' }),
        ])
        expect(problems[1]).not.toHaveProperty('candidates')
      })
    })

    it('親 Epic の子の一覧を読まずに番号の無い題を渡すと、読み取りを案内し、番号の候補を添えない', async () => {
      await explains('`reads.sub_issues` を渡さずに、番号の無い題の子を起票するテストです。番号を決められないため、`read-required` の問題と、候補の無い `title-order` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ title: '[Task] 一覧に状態を出す' }, { project_fields: PROJECT_FIELDS })))
      await thenStep('読み取りを案内する problem が返り、番号の候補は添えられない', () => {
        expect(problems).toEqual([expect.objectContaining({ field: 'reads.sub_issues', code: 'read-required' }), expect.objectContaining({ field: 'title', code: 'title-order' })])
        expect(problems[1]).not.toHaveProperty('candidates')
      })
    })
  })

  describe('親 Epic の sub-issue の読み取りの不足', () => {
    it.for([
      { name: '41 件のうち 30 件', total: 41, pages: [subIssuePage(1, 30)], message: 'has 30 of the 41 sub-issues of acme/demo/3: read the rest with issue_read (method get_sub_issues, page 1, perPage 100)' },
      { name: '130 件のうち 100 件', total: 130, pages: [subIssuePage(1, 100)], message: 'has 100 of the 130 sub-issues of acme/demo/3: read the rest with issue_read (method get_sub_issues, page 2, perPage 100)' },
      { name: '41 件のうち、重複する 2 つのページの 30 件', total: 41, pages: [subIssuePage(1, 20), subIssuePage(11, 30)], message: 'has 30 of the 41 sub-issues' },
      { name: 'URL の無い 41 件のうち、重複する 2 つのページの 30 件', total: 41, pages: [subIssuePage(1, 20, order => ({ id: 9000 + order })), subIssuePage(11, 30, order => ({ id: 9000 + order }))], message: 'has 30 of the 41 sub-issues' },
      { name: 'URL と ID の無い 41 件のうち、重複する 2 つのページの 30 件', total: 41, pages: [subIssuePage(1, 20, () => ({})), subIssuePage(11, 30, () => ({}))], message: 'has 30 of the 41 sub-issues' },
    ])('$name だけを渡すと、続きのページを案内し、番号の候補と番号の案を返さない', async ({ name, total, pages, message }) => {
      await explains(`親 Epic の sub-issue の${name}だけを \`reads.sub_issues\` に渡し、番号の無い題を確認するテストです。続きのページの読み取りを案内し、番号の候補と \`plan\` の \`order\` を返さないことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ title: '[Task] 一覧に状態を出す' }, { ...CHILD_READS, issues: [epicRead({ sub_issues_summary: { total } })], sub_issues: pages }))
      await thenStep('続きのページを案内する problem が返り、番号の候補と番号の案は返らない', () => {
        const problems = problemsOf(outcome)
        expect(problems).toEqual([
          expect.objectContaining({ field: 'reads.sub_issues', code: 'read-required' }),
          expect.objectContaining({ field: 'title', code: 'title-order' }),
        ])
        expect(problems[0]?.['message']).toContain(message)
        expect(problems[1]).not.toHaveProperty('candidates')
        expect(outcome.structured['plan']).toEqual([{ key: 'issues[0]', blockedBy: [], approach: 'alone' }])
      })
    })

    it('読み取った sub-issue の番号と重複する題を、読み取りが足りないまま渡すと、番号の候補を添えずに重複を知らせる', async () => {
      await explains('41 件の sub-issue のうち 30 件だけを渡し、読み取った番号 `#3-01` を題に指定するテストです。`order-conflict` の問題を返し、未使用かを確認できない番号を候補に含めないことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ title: '[Task] #3-01: 一覧に状態を出す' }, { ...CHILD_READS, issues: [epicRead({ sub_issues_summary: { total: 41 } })], sub_issues: [subIssuePage(1, 30)] })))
      await thenStep('番号の候補の無い order-conflict の problem が返る', () => {
        expect(problems.map(problem => problem['code'])).toEqual(['read-required', 'order-conflict'])
        expect(problems[1]).not.toHaveProperty('candidates')
        expect(problems[1]?.['message']).not.toContain('next free order')
      })
    })

    it('接頭辞の無い題を、読み取りが足りないまま渡すと、題の番号を残した候補を返す', async () => {
      await explains('41 件の sub-issue のうち 30 件だけを渡し、`#3-42:` で始まる接頭辞の無い題を確認するテストです。`title-prefix` の候補に、指定した番号が残ることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const problems = await whenStep('issue_check を呼ぶ', async () => problemsOf(await createOne({ title: '#3-42: 一覧に状態を出す' }, { ...CHILD_READS, issues: [epicRead({ sub_issues_summary: { total: 41 } })], sub_issues: [subIssuePage(1, 30)] })))
      await thenStep('題の番号を残した候補が返る', () => {
        expect(problems).toContainEqual(expect.objectContaining({ field: 'title', code: 'title-prefix', candidates: ['[Task] #3-42: 一覧に状態を出す'] }))
      })
    })

    it.for([
      { name: '空のページまで読み取っても件数が足りない', children: { sub_issues_summary: { total: 3 } }, pages: [subIssuePage(1, 1), subIssuePage(2, 1)], warnings: ['2 of the 3 sub-issues of acme/demo/3 cannot be read; an order one of them uses is not detected'] },
      { name: '件数の項目が無く、sub-issue があると分かる', children: { has_children: true }, pages: [subIssuePage(1, 1)], warnings: ['the result of issue_read for acme/demo/3 has no number of sub-issues; whether reads.sub_issues has all of them is not checked'] },
      { name: '件数の項目も、sub-issue の有無の項目も無い', children: {}, pages: [subIssuePage(1, 1)], warnings: ['the result of issue_read for acme/demo/3 has no number of sub-issues; whether reads.sub_issues has all of them is not checked'] },
      { name: '件数の項目が無く、sub-issue が無いと分かる', children: { has_children: false }, pages: [subIssuePage(2, 1)], warnings: undefined },
    ])('$name と、problem にせず、確認していないことだけを warning で返す', async ({ name, children, pages, warnings }) => {
      await explains(`親 Epic の読み取りの結果で、${name}場合の起票のテストです。問題を返さず、すべての sub-issue を確認していない場合にだけ \`warnings\` を返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({}, { ...CHILD_READS, issues: [epicRead(children)], sub_issues: pages }))
      await thenStep('problem が無く、確認していないことだけの warning が返る', () => {
        expect(outcome.structured['problems']).toEqual([])
        expect(outcome.structured['warnings']).toEqual(warnings)
      })
    })
  })

  describe('設定の無いリポジトリのボード', () => {
    it.for([
      { name: '列の欄があるボード', fields: boardFields(), codes: [['repo', 'not-in-project']] },
      { name: '列の欄が無いボード', fields: { fields: { fields: [{ id: 103, node_id: 'PVTSSF_area', name: 'Area', data_type: 'single_select', options: [option('a1', 'cli')] }] } }, codes: [['repo', 'not-in-project'], ['reads.project_fields', 'board']] },
    ])('設定の無いリポジトリへの起票で $name を読むと、列の欄が無いときだけ board の problem を加える', async ({ name, fields, codes }) => {
      await explains(`プロジェクトの設定に存在しないリポジトリへの起票で、${name}を \`reads.project_fields\` に渡すテストです。\`not-in-project\` の問題を返し、列の欄が存在しなければ \`board\` の問題も返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ repo: 'other', project_fields: READY }, { ...CHILD_READS, project_fields: fields }))
      await thenStep('期待する problem が返る', () => {
        expect(codesOf(outcome)).toEqual(codes)
      })
    })
  })

  describe('前提と Waits for merge の節', () => {
    const PREREQUISITE_READS = { ...CHILD_READS, issues: [...CHILD_READS.issues, prerequisiteRead(5)] }

    it('ボードの列に Ready と Blocked が無いと、前提を持つ Issue を Ready に置く warning を返す', async () => {
      await explains('列の欄に `Ready` と `Blocked` の選択肢が存在しないボードで、前提を持つ task を起票するテストです。`Blocked` の列が無いことを `warnings` で示し、置く列を `Ready` とすることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const workflow = givenStepSync('pecot-status の欄の定義がある', () => ({ id: 101, node_id: 'PVTSSF_workflow', name: 'pecot-status', data_type: 'single_select', options: [option('o1', 'Backlog'), option('o4', 'Active')] }))
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: [{ issue: 'acme/demo/5' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }, { ...PREREQUISITE_READS, project_fields: { fields: { fields: [workflow] } } }))
      await thenStep('前提を持つ Issue を Ready に置く warning が返る', () => {
        expect(problemsOf(outcome)).toEqual([expect.objectContaining({ field: 'project_fields.pecot-status', code: 'column', candidates: ['Ready'] })])
        expect(outcome.structured['warnings']).toEqual(['the board has no Blocked column; an Issue with blocked-by is placed in Ready'])
      })
    })

    it('前提を 51 件渡すと、blocked_by の上限の problem にする', async () => {
      await explains('1 つの Issue に付けられる前提の上限（50 件）を超える `blocked_by` を渡した起票のテストです。`blocked_by` の `limit` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const blockedBy = givenStepSync('前提の一覧がある', () => Array.from({ length: 51 }, (_, index) => ({ issue: `acme/demo/${String(index + 10)}` })))
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: blockedBy, project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }))
      await thenStep('blocked_by の上限の problem が返る', () => {
        expect(codesOf(outcome)).toContainEqual(['blocked_by', 'limit'])
      })
    })

    it.for([
      { name: 'wait stack の前提に理由', entry: { issue: 'acme/demo/5', wait: 'stack', reason: '先に要る' }, code: 'unexpected' },
      { name: 'wait merge の前提に 2 行の理由', entry: { issue: 'acme/demo/5', wait: 'merge', reason: '先に要る\n後で使う' }, code: 'value' },
    ])('$name を書くと、reason の problem にする', async ({ name, entry, code }) => {
      await explains(`\`blocked_by\` に${name}を書いた起票のテストです。\`blocked_by[0].reason\` の \`${code}\` の問題を返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ blocked_by: [entry], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }, PREREQUISITE_READS))
      await thenStep('reason の problem が返る', () => {
        expect(codesOf(outcome)).toContainEqual(['blocked_by[0].reason', code])
      })
    })

    it('create の本文の Waits for merge の節の行が形を外れると、行の形を添えて problem にする', async () => {
      await explains('`method` が `create` で、本文の `Waits for merge` の節に理由の無い行を持つ場合のテストです。`waits-for-merge` の問題を返し、その文に `- #N: <reason>` の形を含めることを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ body: `${TASK_BODY}\n## Waits for merge\n\n- #5: \n` }))
      await thenStep('行の形を添えた problem が返る', () => {
        const problems = problemsOf(outcome)
        expect(problems).toEqual([expect.objectContaining({ field: 'body', code: 'waits-for-merge' })])
        expect(problems[0]?.['message']).toContain('- #N: <reason>')
      })
    })

    it.for([
      { name: '同じ理由', line: '- #5: スキーマが先に要る', messages: [] },
      { name: '違う理由', line: '- #5: 別の理由', messages: ['the reason of #5 in the ## Waits for merge section differs from blocked_by'] },
    ])('既存の Issue を wait merge で待ち、節に $name の行を書くと、理由が違うときだけ problem にする', async ({ name, line, messages }) => {
      await explains(`既存の Issue \`acme/demo/5\` を \`wait: merge\` で待ち、本文の \`Waits for merge\` の節に${name}の行を書いた起票のテストです。\`blocked_by\` と理由が違う場合にだけ問題を返すことを確認します。`)
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => createOne({ body: `${TASK_BODY}\n## Waits for merge\n\n${line}\n`, blocked_by: [{ issue: 'acme/demo/5', wait: 'merge', reason: 'スキーマが先に要る' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] }, PREREQUISITE_READS))
      await thenStep('理由が違うときだけ problem が返る', () => {
        expect(PROBLEMS.parse(outcome.structured['problems']).map(problem => problem['message'])).toEqual(messages)
        expect(outcome.structured['plan']).toEqual([{ key: 'issues[0]', order: 2, blockedBy: [{ issue: '#5', wait: 'merge' }], approach: 'wait-merge' }])
      })
    })

    it('Waits for merge の節が wait merge でない Issue の行を持つと、その行を外す problem を行ごとに返す', async () => {
      await explains('一括の後の Issue が先の Issue を `wait: stack` で待ち、本文の `Waits for merge` の節に、待たない Issue の行を並べたテストです。一括の key・同じリポの番号・別のリポの番号の行ごとに、外すよう求める問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const section = givenStepSync('Waits for merge の節がある', () => ['- {{issue:first}}: 先に要る', '- #5: 先に要る', '- #900000007: 先に要る', '- other/demo#900000001: 先に要る', '- acme/other#900000001: 先に要る'].join('\n'))
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY },
        { key: 'second', ...CHILD, title: '[Task] #3-03: 後に作る Issue', body: `${SECOND_BODY}\n## Waits for merge\n\n${section}\n`, blocked_by: [{ issue: 'first' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] },
      ], reads: CHILD_READS }))
      await thenStep('その行を外す problem が行ごとに返る', () => {
        const shown = problemsOf(outcome).map(problem => String(problem['message']).replace(/^remove the line of (.+) from the .*$/u, '$1'))
        expect(shown).toEqual(['first', '#5', '#900000007', 'other/demo#900000001', 'acme/other#900000001'])
      })
    })

    it('一括で同じ key を 2 件に付けると、key の重なりを problem にする', async () => {
      await explains('一括の起票で、2 件の Issue に同じ `key` を付けたテストです。`key` の `duplicate-key` の問題を返すことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY },
        { key: 'first', ...CHILD, title: '[Task] #3-03: 後に作る Issue', body: FIRST_BODY },
      ], reads: CHILD_READS }))
      await thenStep('key の重なりの problem が返る', () => {
        expect(codesOf(outcome)).toContainEqual(['key', 'duplicate-key'])
      })
    })

    it('前提に一括の後に並ぶ key を書くと、blocked_by の problem にし、plan を返さない', async () => {
      await explains('一括の先の Issue の `blocked_by` に、後に並ぶ Issue の `key` を書いたテストです。前提を解決できないため `blocked-by` の問題を返し、`plan` を返さないことを確認します。')
      givenStepSync('プロジェクトの設定がある', () => {
        useProject()
      })
      const outcome = await whenStep('issue_check を呼ぶ', () => check({ method: 'create', issues: [
        { key: 'first', ...CHILD, title: '[Task] #3-02: 先に作る Issue', body: FIRST_BODY, blocked_by: [{ issue: 'second' }], project_fields: [{ name: 'pecot-status', value: 'Blocked' }] },
        { key: 'second', ...CHILD, title: '[Task] #3-03: 後に作る Issue', body: FIRST_BODY },
      ], reads: CHILD_READS }))
      await thenStep('blocked_by の problem が返り、plan は返らない', () => {
        expect(codesOf(outcome)).toEqual([['blocked_by', 'blocked-by']])
        expect(outcome.structured).not.toHaveProperty('plan')
      })
    })
  })
})
