/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World を step で書き換える */
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { Given, Then, When, World, setWorldConstructor } from '@cucumber/cucumber'
import { z } from 'zod'

import { ISSUE_COMMENT_CHECK_TOOLS } from '../../../src/commands/issue-comment-check.js'
import { createMcpServer } from '../../../src/mcp/server.js'

const ARGUMENTS = z.record(z.string(), z.unknown())
const PROBLEMS = z.array(z.looseObject({ code: z.string(), message: z.string() }))
const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: z.looseObject({ problems: PROBLEMS }) })

type Problem = z.infer<typeof PROBLEMS>[number]

class PlanCommentWorld extends World {
  body = ''
  isError = false
  problems: readonly Problem[] = []
}

setWorldConstructor(PlanCommentWorld)

const STORY = [
  '## Story — 利用者が、CSV を表計算ソフトで開ける',
  '',
  '利用者は、mytool の一覧を表計算ソフトで開きたい。',
]

const RULES = [
  '## Rules — 1 つのルールを 1 つの例で確かめる',
  '',
  '`tests/features/export.feature`',
  '',
  '```gherkin',
  'Feature: mytool export',
  '',
  '  Rule: CSV を指定すると、値を 1 つのセルに書き出す',
  '',
  '    @e2e',
  '    Example: カンマを含む値',
  '      Given カンマを含む値を持つ行がある',
  '      When 利用者が次のコマンドを打つ',
  '        """',
  '        mytool export --format csv > out.csv',
  '        """',
  '      Then カンマを含む値が 1 つのセルに戻る',
  '```',
]

const APPROACH = [
  '## Approach — 書き手を形式ごとに分ける',
  '',
  '- 形式ごとの書き手のファイルを 1 つ置く',
]

const QUESTIONS = [
  '## Questions — 未解決の質問は無い',
  '',
  '- 表計算ソフトは devcontainer に入っていない',
]

const VERIFICATION = [
  '## Verification — テストを先に commit し、失敗を確認する',
  '',
  '1. テストを commit し、失敗を確認する',
  '2. 実装する',
  '3. パスを確認する',
]

function planBody(approach: readonly string[]): string {
  return [...STORY, '', ...RULES, '', ...approach, '', ...QUESTIONS, '', ...VERIFICATION, ''].join('\n')
}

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

Given('5 つの h2 を順に持ち、どの見出しにも要約がある計画の本文がある', function (this: PlanCommentWorld) {
  this.body = planBody(APPROACH)
})

Given('## Plan と ## PECOT-Workflow の下に h3 を並べた計画の本文がある', function (this: PlanCommentWorld) {
  this.body = OLD_FORM_BODY
})

Given('Approach に <details> を含み、ほかは 5 つの h2 に合う計画の本文がある', function (this: PlanCommentWorld) {
  this.body = planBody([...APPROACH, '', '<details>', '<summary>詳細</summary>', '', '- 列の順は一覧と同じにする', '', '</details>'])
})

When('スレッドの Claude が、その本文で issue_comment_check を呼ぶ', async function (this: PlanCommentWorld, arguments_: string) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createMcpServer(ISSUE_COMMENT_CHECK_TOOLS)
  const client = new Client({ name: 'plan-comment', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const parsed = ARGUMENTS.parse(JSON.parse(arguments_))
    const called = await client.callTool({ name: 'issue_comment_check', arguments: { ...parsed, body: this.body } })
    const result = RESULT.parse(called)
    this.isError = result.isError === true
    this.problems = result.structuredContent.problems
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

function expectProblem(world: PlanCommentWorld, code: string, isMatch: (message: string) => boolean, expected: string): void {
  if (world.problems.every(problem => problem.code !== code || !isMatch(problem.message))) {
    throw new Error(`code が ${code} で ${expected}項目が無い。problems:\n${describeProblems(world.problems)}`)
  }
}

Then('結果の isError が false で、structuredContent の problems が空になる', function (this: PlanCommentWorld) {
  if (this.isError) throw new Error('isError が true になった')
  if (this.problems.length > 0) throw new Error(`problems が空でない:\n${describeProblems(this.problems)}`)
})

Then('structuredContent の problems に、code が {word} で {string} を含む項目がある', function (this: PlanCommentWorld, code: string, text: string) {
  expectProblem(this, code, message => message.includes(text), `"${text}" を含む`)
})

Then('code が {word} で {string} を含む項目がある', function (this: PlanCommentWorld, code: string, text: string) {
  expectProblem(this, code, message => message.includes(text), `"${text}" を含む`)
})

Then('structuredContent の problems に、code が {word} で {string} の項目がある', function (this: PlanCommentWorld, code: string, text: string) {
  expectProblem(this, code, message => message.endsWith(`: ${text}`), `"${text}" の`)
})
