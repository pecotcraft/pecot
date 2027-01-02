/**
@module-tag component
*/
// 公式の MCP の読み取りの結果から、Issue 1 件の前提をそろえて判定する処理の振る舞い。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { createIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { createRepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { boardShapeOf, parseReads } from '../check-reads.js'
import { dependencyReads, judgeFromReads } from '../readiness-reads.js'
import type { ReadJudgment } from '../readiness-reads.js'
import { capture } from './support.js'

testFeature('PW-MCP-ISSUE_JUDGE')

useIsolatedEnvironment()

const HOME = createRepositoryReference('acme', 'app')
const output = (): ReturnType<typeof createOutput> => createOutput(false, capture())
const issueRead = (number: number, extra: Readonly<Record<string, unknown>> = {}): unknown => ({ issue: { number, title: `[Task] T${String(number)}`, state: 'open', html_url: `https://github.com/acme/app/issues/${String(number)}`, ...extra } })
const blockedBy = (numbers: readonly number[], hasNextPage = false): unknown => ({ issues: numbers.map(number => ({ number, title: `T${String(number)}`, state: 'open', html_url: `https://github.com/acme/app/issues/${String(number)}` })), pageInfo: { hasNextPage } })

// acme/app/7 を、issues と、7 の get_blocked_by の結果から判定する。blocked が undefined なら、7 の前提を読んでいない
function judge(issues: readonly unknown[], blocked: unknown): ReadJudgment {
  const { reads } = dependencyReads(output(), blocked === undefined ? [] : [{ issue: 'acme/app/7', result: blocked }])
  return judgeFromReads({ ref: createIssueReference(HOME, 7), reads: parseReads(output(), { issues }, undefined), blockedBy: reads, board: boardShapeOf([], undefined), developmentBranch: 'main' })
}

describe('dependencyReads', () => {
  it('issue が owner/repo/番号 の形でないと、その置き場所を示す problem を返し、ほかの結果は読む', async () => {
    await explains('`dependencyReads` のテストです。`issue` が `owner/repo/番号` の形でない要素がある場合に、その要素の置き場所を示す `value` の problem を返し、正しい要素の結果は読み取ることを確認します。')
    const entries = givenStepSync('形の誤った要素と、正しい要素がある', () => [{ issue: 'not a reference', result: blockedBy([]) }, { issue: 'acme/app/7', result: blockedBy([]) }])
    const result = whenStepSync('Issue ごとの結果にする', () => dependencyReads(output(), entries))
    thenStepSync('誤った要素の problem と、正しい要素の結果を返す', () => {
      expect(result.problems).toEqual([{ field: 'reads.blocked_by[0].issue', code: 'value', message: 'not a reference is not owner/repo/N' }])
      expect(result.reads.size).toBe(1)
    })
  })
})

describe('judgeFromReads', () => {
  it.for([
    { name: '前提を読んでいない', issues: [issueRead(7)], blocked: undefined, field: 'reads.blocked_by', message: 'read the blocked-by of acme/app/7' },
    { name: '前提の続きのページがある', issues: [issueRead(7)], blocked: blockedBy([], true), field: 'reads.blocked_by', message: 'has more pages' },
    { name: '判定する Issue を読んでいない', issues: [], blocked: blockedBy([]), field: 'reads.issues', message: 'read acme/app/7 with issue_read' },
    { name: '前提の Issue を読んでいない', issues: [issueRead(7)], blocked: blockedBy([5]), field: 'reads.issues', message: 'read acme/app/5 with issue_read' },
  ])('$name 場合は、判定せずに、読む結果を示す problem を返す', async ({ name, issues, blocked, field, message }) => {
    await explains(`\`judgeFromReads\` のテストです。${name}場合に、判定をせず、読む必要のある結果を示す \`read-required\` の problem を 1 件返すことを確認します。`)
    const input = givenStepSync(name, () => ({ issues, blocked }))
    const judgment = whenStepSync('判定する', () => judge(input.issues, input.blocked))
    thenStepSync('読む結果を示す problem を返す', () => {
      const problems = judgment.kind === 'unread' ? judgment.problems : []
      expect(problems.map(problem => ({ field: problem.field, code: problem.code }))).toEqual([{ field, code: 'read-required' }])
      expect(problems[0]?.message).toContain(message)
    })
  })

  it.for([
    { name: '節が無い', body: 'text', wait: 'stack', reason: undefined },
    { name: '節に前提の行がある', body: '## Waits for merge\n\n- #5: 理由\n', wait: 'merge', reason: '理由' },
    { name: '節が読み取れない', body: '## Waits for merge\n\nbroken\n', wait: 'merge', reason: undefined },
  ])('本文の Waits for merge の$name 場合は、前提の種類を $wait にする', async ({ name, body, wait, reason }) => {
    await explains(`\`judgeFromReads\` のテストです。本文の \`## Waits for merge\` の${name}場合に、前提の種類が \`${wait}\` になることを確認します。`)
    const issues = givenStepSync(`本文の${name} Issue 7 と、前提の Issue 5 を読んでいる`, () => [issueRead(7, { body }), issueRead(5)])
    const judgment = whenStepSync('判定する', () => judge(issues, blockedBy([5])))
    thenStepSync('前提の種類と理由が、本文のとおりになる', () => {
      expect(judgment).toMatchObject({ kind: 'judged', prerequisites: [{ wait, reason }] })
    })
  })

  it.for([
    { title: '[Epic] E', kind: 'epic' },
    { title: '[Tracker] T', kind: 'tracker' },
    { title: '[Task] T', kind: 'task' },
  ])('題が $title の Issue は、種類を $kind にする', async ({ title, kind }) => {
    await explains(`\`judgeFromReads\` のテストです。題が \`${title}\` の Issue を判定した場合に、Issue の種類が \`${kind}\` になることを確認します。`)
    const issues = givenStepSync(`題が ${title} の Issue がある`, () => [issueRead(7, { title })])
    const judgment = whenStepSync('判定する', () => judge(issues, blockedBy([])))
    thenStepSync('Issue の種類が題の接頭辞のとおりになる', () => {
      expect(judgment).toMatchObject({ kind: 'judged', target: { kind } })
    })
  })
})
