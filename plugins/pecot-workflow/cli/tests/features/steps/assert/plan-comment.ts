/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { ISSUE_COMMENT_CHECK_TOOLS } from '../../../../src/commands/issue-comment-check.js'
import { createMcpServer } from '../../../../src/mcp/server.js'

const ARGUMENTS = z.record(z.string(), z.unknown())
const PROBLEMS = z.array(z.looseObject({ code: z.string(), message: z.string() }))
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: z.looseObject({ problems: PROBLEMS }) })

type Problem = z.infer<typeof PROBLEMS>[number]

interface PlanCommentState {
  body: string
  isError: boolean
  problems: readonly Problem[]
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, PlanCommentState>()

function stateOf(world: World): PlanCommentState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: PlanCommentState = { body: '', isError: false, problems: [] }
  STATES.set(world, created)
  return created
}

const STORY = [
  '## Story',
  '',
  '利用者は、mytool の一覧を表計算ソフトで開きたい。',
]

const RULES = [
  '## Rules',
  '',
  '### Rule 1. CSV を指定すると、値を 1 つのセルに書き出す',
  '',
  '#### Example: カンマを含む値も、1 つのセルに収まる（テストレベル: システムテスト）',
  '',
  '- **Given**',
  '  - 一覧に、値にカンマを含む行がある',
  '- **When**',
  '  - 利用者が `mytool export --format csv > out.csv` を実行する',
  '- **Then**',
  '  - カンマを含む値が、1 つのセルに収まる',
]

const QUESTIONS = [
  '## Questions',
  '',
  '### Q1. 列の見出しは、一覧の表示と同じ名前にしますか',
  '',
  '同じ名前にする。利用者が一覧と見比べるため',
  '',
  '### Q2. 列の順を、利用者が変えられるようにしますか',
  '',
  '変えない。利用者が 2 つの順を覚えることになるため',
]

const PLAN_BODY = [...STORY, '', ...RULES, '', ...QUESTIONS, ''].join('\n')

const OLD_FORM_BODY = [
  '## Plan',
  '',
  'CSV を書き出せるようにする。',
  '',
  '### Context',
  '',
  'JSON しか書き出せない。',
  '',
  '### Scenarios',
  '',
  'シナリオは 1 つ。',
  '',
  '### Approach',
  '',
  '書き手を足す。',
  '',
  '### Files',
  '',
  '- `src/export.py`',
  '',
  '### Notes',
  '',
  'なし',
  '',
  '## PECOT-Workflow',
  '',
  'テストを先に commit する。',
  '',
  '### Verification',
  '',
  'テストの commit・実装・パスの確認の順に進める。',
  '',
].join('\n')

Given('3 つの h2 の下に、Rule 1 の Rule・Example・Q1 の質問の見出しを立てた計画の本文がある', function (this: World) {
  stateOf(this).body = PLAN_BODY
})

Given('## Plan と ## PECOT-Workflow の下に h3 を並べた計画の本文がある', function (this: World) {
  stateOf(this).body = OLD_FORM_BODY
})

When('スレッドの Claude が、その本文で issue_comment_check を呼ぶ', async function (this: World, arguments_: string) {
  const state = stateOf(this)
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer(ISSUE_COMMENT_CHECK_TOOLS)
  const client = new Client({ name: 'plan-comment', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const parsed = ARGUMENTS.parse(JSON.parse(arguments_))
    const called = await client.callTool({ name: 'issue_comment_check', arguments: { ...parsed, body: state.body } })
    const result = RESULT.parse(called)
    state.isError = result.isError === true
    state.problems = result.structuredContent.problems
    this.attach(JSON.stringify(result.structuredContent, undefined, 2), { mediaType: 'application/json', fileName: 'structuredContent' })
  }
  finally {
    await client.close()
    await server.close()
  }
})

function describeProblems(problems: readonly Problem[]): string {
  return problems.length === 0 ? '(なし)' : problems.map(problem => `${problem.code}: ${problem.message}`).join('\n')
}

Then('結果の isError が false で、structuredContent の problems が空になる', function (this: World) {
  const state = stateOf(this)
  if (state.isError) throw new Error('isError が true になった')
  if (state.problems.length > 0) throw new Error(`problems が空でない:\n${describeProblems(state.problems)}`)
})

Then('structuredContent の problems に、code が {word} で {string} を含む項目がある', function (this: World, code: string, text: string) {
  const { problems } = stateOf(this)
  if (problems.every(problem => problem.code !== code || !problem.message.includes(text))) {
    throw new Error(`code が ${code} で "${text}" を含む項目が無い。problems:\n${describeProblems(problems)}`)
  }
})
