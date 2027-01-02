/**
@module-tag component-integration
*/
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- 読み取りの結果の形の値は readonly にしない */
// project_check の、.feature のシナリオに無い細部を、MCP のツールの結果で確かめる。読み取りは公式の GitHub MCP の結果の形で渡す。
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { tool } from '../../src/commands/project-check.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import type { ToolOutcome } from '../_helpers/mcp-client.js'

testFeature('PW-MCP-PROJECT_CHECK')

useIsolatedEnvironment()

type Json = Record<string, unknown>

const PROBLEMS = z.array(z.record(z.string(), z.unknown()))
const WORKFLOW_NAMES = ['Pending', 'Backlog', 'Blocked', 'Ready', 'Active', 'In Review', 'Archived']
const STATUS_NAMES = ['Todo', 'In Progress', 'Done', 'Needs Attention']

const field = (id: number, name: string, names?: readonly string[]): Json => ({
  id,
  node_id: `PVTF_${String(id)}`,
  name,
  data_type: names === undefined ? 'text' : 'single_select',
  ...names !== undefined && { options: names.map((option, index) => ({ id: `o${String(id)}_${String(index)}`, name: { raw: option } })) },
})
const workflow = (names: readonly string[] = WORKFLOW_NAMES): Json => field(2, 'pecot-status', names)
const status = (names: readonly string[] = STATUS_NAMES): Json => field(3, 'Status', names)
const fieldsRead = (fields: readonly Json[]): Json => ({ fields: { fields, pageInfo: { hasNextPage: false } } })
// list_project_fields の content の text の形。欄に project_url が付き、pageInfo は最上位に並ぶ
const textFieldsRead = (fields: readonly Json[], hasNextPage = false): Json => ({ fields: fields.map(read => ({ ...read, project_url: 'https://github.com/users/acme/projects/1' })), pageInfo: { hasNextPage } })
const option = (name: string): Json => ({ name })

async function check(read: Json, arguments_: Readonly<Record<string, unknown>> = {}): Promise<ToolOutcome> {
  return await callToolOnce([tool], 'project_check', { owner: 'acme', project: 1, reads: { fields: read }, ...arguments_ })
}

function problemsOf(outcome: Readonly<ToolOutcome>): readonly Readonly<Record<string, unknown>>[] {
  expect(outcome.isError).toBe(false)
  return PROBLEMS.parse(outcome.structured['problems'])
}

const codesOf = (outcome: Readonly<ToolOutcome>): readonly (readonly unknown[])[] => problemsOf(outcome).map(problem => [problem['field'], problem['code']])

describe('project_check', () => {
  it('pecot-status の欄が無いと、作成する選択肢の色と説明も案内する', async () => {
    await explains('`project_check` の `pecot-status` が存在しないボードのテストです。作成する選択肢を、色と説明を付けて案内することを確認します。')
    const read = givenStepSync('pecot-status の無い欄の一覧がある', () => fieldsRead([field(1, 'Title'), status()]))
    const outcome = await whenStep('project_check を呼ぶ', () => check(read))
    await thenStep('最初の選択肢の色と説明が案内される', () => {
      expect(problemsOf(outcome)[0]?.['message']).toMatch(/^the board has no pecot-status field; add a create change with these options in this order: Pending \(color GRAY, description "Items on hold/u)
    })
  })

  it.for([
    { name: 'Done だけがある', options: ['Done'], expected: [' before Done, ', ' after Todo, ', ' at the end; '] },
    { name: 'In Progress と Done がある', options: ['In Progress', 'Done'], expected: [' before In Progress, ', ' at the end; '] },
    { name: 'Todo と Done がある', options: ['Todo', 'Done'], expected: [' after Todo, ', ' at the end; '] },
    { name: 'Triage だけがある', options: ['Triage'], expected: [' at the end, ', ' after Todo, ', ' at the end; '] },
  ])('Status に $name と、不足する選択肢ごとに追加する位置を案内する', async ({ name, options, expected }) => {
    await explains(`\`project_check\` の \`Status\` の選択肢が不足しているボードのテストです。${name}場合に、不足する選択肢を、今の並びに合う位置へ追加するように案内することを確認します。`)
    const read = givenStepSync(`Status に ${name}欄の一覧がある`, () => fieldsRead([workflow(), status(options)]))
    const outcome = await whenStep('project_check を呼ぶ', () => check(read))
    await thenStep('不足する選択肢ごとに、追加する位置が案内される', () => {
      expect(String(problemsOf(outcome)[0]?.['message']).match(/(?<=\)) (?:after|before|at)[\w ]+[,;] /gu)).toEqual(expected)
    })
  })

  it('大文字と小文字だけが違う選択肢は、不足としない', async () => {
    await explains('`project_check` の選択肢の名前のテストです。大文字と小文字だけが違う選択肢を、不足として返さないことを確認します。')
    const read = givenStepSync('小文字の選択肢の欄の一覧がある', () => fieldsRead([workflow(WORKFLOW_NAMES.map(name => name.toLowerCase())), status(STATUS_NAMES.map(name => name.toLowerCase()))]))
    const outcome = await whenStep('project_check を呼ぶ', () => check(read))
    await thenStep('不足が無いと判定される', () => {
      expect(outcome).toMatchObject({ isError: false, structured: { problems: [], deletable: [] }, text: 'ok' })
    })
  })

  it('適用できない変更とカードの値を失う変更に、変更の順に problem を返す', async () => {
    await explains('`project_check` の `changes` の誤りのテストです。適用できない変更と、カードの値を失う変更が混在する場合に、変更の位置ごとの問題を返すことを確認します。')
    const changes = givenStepSync('ボードの欄への変更の一覧がある', () => [
      { action: 'create', name: 'Status', options: [option('x')] },
      { action: 'rename', name: 'Missing', to: 'y' },
      { action: 'rename', name: 'Title', to: 'Status' },
      { action: 'set-options', name: 'Title', options: [option('x')] },
      { action: 'set-options', name: 'Status', options: [option('Todo')] },
      { action: 'delete', name: 'Title' },
    ])
    const outcome = await whenStep('project_check を呼ぶ', () => check(fieldsRead([field(1, 'Title'), workflow(), status()]), { changes }))
    await thenStep('変更の位置ごとの problem と、変更の後の不足が返る', () => {
      expect(codesOf(outcome)).toEqual([
        ['changes[0]', 'already-exists'],
        ['changes[1]', 'not-found'],
        ['changes[2]', 'already-exists'],
        ['changes[3]', 'field-type'],
        ['changes[4]', 'option-removed'],
        ['changes[5]', 'field-removed'],
        ['Status', 'missing-option'],
      ])
      expect(problemsOf(outcome)[4]?.['candidates']).toEqual(STATUS_NAMES)
    })
  })

  it('Status と pecot-lane が単一選択の欄でないと、欄ごとに field-type の problem を返す', async () => {
    await explains('`project_check` の欄の種類のテストです。`Status` と `pecot-lane` がテキストの欄の場合に、欄ごとに `field-type` の問題を返すことを確認します。')
    const read = givenStepSync('Status と pecot-lane がテキストの欄の一覧がある', () => fieldsRead([workflow(), field(3, 'Status'), field(4, 'pecot-lane')]))
    const outcome = await whenStep('作業の領域を指定して project_check を呼ぶ', () => check(read, { lanes: ['web'] }))
    await thenStep('欄ごとに field-type の problem が返る', () => {
      expect(codesOf(outcome)).toEqual([['Status', 'field-type'], ['pecot-lane', 'field-type']])
    })
  })

  it('不足する欄と、pecot が使用しない欄の両方があると、結果の文に両方を記載する', async () => {
    await explains('`project_check` の結果の文のテストです。不足する選択肢と、pecot が使用しない欄の両方を、1 行の文で返すことを確認します。削除の承認の案内も確認します。')
    const read = givenStepSync('Blocked が無く、pecot-priority と pecot-size のある欄の一覧がある', () => fieldsRead([workflow(WORKFLOW_NAMES.filter(name => name !== 'Blocked')), status(), field(5, 'pecot-size', ['S']), field(6, 'pecot-priority', ['P1'])]))
    const outcome = await whenStep('project_check を呼ぶ', () => check(read))
    await thenStep('不足する選択肢と、承認の後に削除できる欄が記載される', () => {
      expect(outcome.text).toMatch(/^pecot-status: pecot-status lacks options: Blocked .*; deletable after the user approves \(deleting a field removes its values on every card\): pecot-priority, pecot-size$/u)
    })
  })

  it('欄の一覧を content の text の形で渡すと、structuredContent の形と同じ problem と deletable を返す', async () => {
    await explains('`project_check` の読み取りの形のテストです。`pecot-status` が存在しない欄の一覧を `content` の text の形で渡した場合に、`structuredContent` の形と同じ結果を返すことを確認します。')
    const board = givenStepSync('pecot-status の無い欄の一覧がある', () => [field(1, 'Title'), status(), field(5, 'pecot-size', ['S'])])
    const structured = await whenStep('structuredContent の形の一覧で project_check を呼ぶ', () => check(fieldsRead(board)))
    const text = await whenStep('content の text の形の一覧で project_check を呼ぶ', () => check(textFieldsRead(board)))
    const more = await whenStep('続きのある text の形の一覧で project_check を呼ぶ', () => check(textFieldsRead(board, true)))
    await thenStep('2 つの形の結果が同じで、続きのある一覧では read-required の problem だけが返る', () => {
      expect(text.structured).toEqual(structured.structured)
      expect(codesOf(text)).toEqual([['pecot-status', 'missing-field']])
      expect(text.structured['deletable']).toEqual(['pecot-size'])
      expect(codesOf(more)).toEqual([['reads.fields', 'read-required']])
    })
  })

  it('欄の一覧が公式の GitHub MCP の結果の形でないと、kind が github-mcp-shape の失敗を返す', async () => {
    await explains('`project_check` の読み取りの形のテストです。欄の一覧が `list_project_fields` の結果の形でない場合に、`kind` が `github-mcp-shape` の失敗を返すことを確認します。')
    const read = givenStepSync('公式の結果の形でない欄の一覧がある', () => ({ fields: 'none' }))
    const outcome = await whenStep('project_check を呼ぶ', () => check(read))
    await thenStep('kind が github-mcp-shape の失敗が返る', () => {
      expect(outcome).toMatchObject({ isError: true, structured: { kind: 'github-mcp-shape' } })
    })
  })
})
