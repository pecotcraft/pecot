import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type {
  AttributeDefinition,
  AttributeError,
  AttributeInput,
  AttributeKind,
  AttributeReading,
  AttributeSource,
  AttributeValidation,
  AttributeValidationContext,
  AttributeValue,
  AttributeWrite,
} from '../attributes.js'
import { ATTRIBUTE_HANDLERS, issueFieldDefinition, issueFieldValueKind, projectFieldDefinition, validateAttributes } from '../attributes.js'
import { compareCodePoints } from '../fuzzy.js'
import { JSON_NULL } from '../json-null.js'

const WORKFLOW_FIELD_ID = 'PVTSSF_workflow'

function field(dataType: string, overrides: Readonly<{ id?: string, name?: string, isIssueField?: boolean, options?: readonly { readonly name: string, readonly startDate?: string }[] }> = {}): Parameters<typeof projectFieldDefinition>[0] {
  return { id: overrides.id ?? `F_${dataType}`, name: overrides.name ?? dataType.toLowerCase(), dataType, isIssueField: overrides.isIssueField ?? false, options: overrides.options ?? [] }
}

describe('projectFieldDefinition', () => {
  it.for([
    { dataType: 'TEXT', kind: 'text' },
    { dataType: 'NUMBER', kind: 'number' },
    { dataType: 'DATE', kind: 'date' },
  ])('$dataType のフィールドは、kind を $kind にして選択肢を持たない', async ({ dataType, kind }) => {
    await explains(`ボードのフィールドを属性の定義に変換する関数（\`projectFieldDefinition\`）のテストです。種類が \`${dataType}\` のフィールドは、\`kind\` を \`${kind}\` とし、選択肢を持たず、書き込める定義になることを確認します。`)
    const input = givenStepSync(`種類が ${dataType} のボードのフィールドがある`, () => field(dataType))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync(`kind が ${kind} で、選択肢を持たず、書き込める定義を返す`, () => {
      expect(definition).toStrictEqual({ name: dataType.toLowerCase(), source: 'project', kind, writable: true })
    })
  })

  it.for([
    { dataType: 'SINGLE_SELECT', kind: 'single_select' },
    { dataType: 'MULTI_SELECT', kind: 'multi_select' },
    { dataType: 'ITERATION', kind: 'iteration' },
  ])('$dataType のフィールドは、kind を $kind にして選択肢を持つ', async ({ dataType, kind }) => {
    await explains(`ボードのフィールドを属性の定義に変換する関数（\`projectFieldDefinition\`）のテストです。種類が \`${dataType}\` のフィールドは、\`kind\` を \`${kind}\` とし、フィールドの選択肢を引き継いだ、書き込める定義になることを確認します。`)
    const options = givenStepSync('2 つの選択肢がある', () => [{ name: 'a' }, { name: 'b', startDate: '2026-01-05' }])
    const definition = whenStepSync(`種類が ${dataType} のボードのフィールドを属性の定義に変換する`, () => projectFieldDefinition(field(dataType, { name: 'Area', options }), WORKFLOW_FIELD_ID))
    thenStepSync(`kind が ${kind} で、選択肢を引き継いだ、書き込める定義を返す`, () => {
      expect(definition).toStrictEqual({ name: 'Area', source: 'project', kind, options, writable: true })
    })
  })

  it('ワークフローのフィールドと id が同じ場合は、名前によらず書き込めない定義とする', async () => {
    await explains('ワークフローのフィールドの id を持つフィールドのテストです。名前が `pecot-status` でも、`writable` が `false` の定義になることを確認します。')
    const input = givenStepSync('workflow のフィールドと id が同じで、名前が pecot-status の単一選択のフィールドがある', () => field('SINGLE_SELECT', { id: WORKFLOW_FIELD_ID, name: 'pecot-status' }))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync('書き込めない定義を返す', () => {
      expect(definition).toMatchObject({ kind: 'single_select', writable: false })
    })
  })

  it('単一選択で名前が Status のフィールドは、組み込みのものとして書き込めない定義にする', async () => {
    await explains('名前が `Status` の単一選択のフィールドのテストです。GitHub の組み込みのフィールドとして、`writable` が `false` の定義になることを確認します。')
    const input = givenStepSync('名前が Status の単一選択のフィールドがある', () => field('SINGLE_SELECT', { name: 'Status' }))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync('組み込みのものとして書き込めない定義を返す', () => {
      expect(definition).toMatchObject({ name: 'Status', writable: false })
    })
  })

  it('名前が Status でも単一選択でないフィールドは、書き込める定義にする', async () => {
    await explains('名前が `Status` で、種類が `TEXT` のフィールドのテストです。組み込みの `Status` ではないため、`writable` が `true` の定義になることを確認します。')
    const input = givenStepSync('名前 Status で種類 TEXT のフィールドがある', () => field('TEXT', { name: 'Status' }))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync('書き込める定義を返す', () => {
      expect(definition).toMatchObject({ name: 'Status', writable: true })
    })
  })

  it.for(['ASSIGNEES', 'LABELS', 'MILESTONE', 'ISSUE_TYPE', 'PARENT_ISSUE'])('Issue の機能を写した %s のフィールドは、属性の定義に含めない', async (dataType) => {
    await explains('Issue の担当者やラベルなどを写した、ボードのフィールドのテストです。属性の定義は組み込みの機能と重複するため、`undefined` を返すことを確認します。')
    const input = givenStepSync(`Issue の機能を写した ${dataType} のボードのフィールドがある`, () => field(dataType))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync('定義を返さない', () => {
      expect(definition).toBeUndefined()
    })
  })

  it('Issue field を写したボードのフィールドは、属性の定義に含めない', async () => {
    await explains('Issue field を写した、ボードのフィールドのテストです。Issue field として別に扱うため、`undefined` を返すことを確認します。')
    const input = givenStepSync('Issue field を写した単一選択のボードのフィールドがある', () => field('SINGLE_SELECT', { isIssueField: true }))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync('定義を返さない', () => {
      expect(definition).toBeUndefined()
    })
  })

  it.for(['TITLE', 'REPOSITORY', 'REVIEWERS', 'LINKED_PULL_REQUESTS', 'TRACKS', 'TRACKED_BY', 'CREATED', 'UPDATED', 'CLOSED', 'SUB_ISSUES_PROGRESS', 'FUTURE_KIND'])('%s のフィールドは、unsupported の書き込めない定義にし、理由に種類を入れる', async (dataType) => {
    await explains('対応していない種類のボードのフィールドのテストです。`kind` が `unsupported` で、`writable` が `false` の定義になり、`unsupportedReason` に GitHub の種類名を入れることを確認します。')
    const input = givenStepSync(`対応していない種類 ${dataType} のボードのフィールドがある`, () => field(dataType, { name: 'X' }))
    const definition = whenStepSync('ボードのフィールドを属性の定義に変換する', () => projectFieldDefinition(input, WORKFLOW_FIELD_ID))
    thenStepSync('unsupported の書き込めない定義を返し、理由に種類名を入れる', () => {
      expect(definition).toStrictEqual({ name: 'X', source: 'project', kind: 'unsupported', writable: false, unsupportedReason: dataType })
    })
  })
})

describe('issueFieldDefinition', () => {
  it.for([
    { dataType: 'TEXT', kind: 'text' },
    { dataType: 'NUMBER', kind: 'number' },
    { dataType: 'DATE', kind: 'date' },
  ])('$dataType の Issue field は、kind を $kind にする', async ({ dataType, kind }) => {
    await explains(`Issue field を属性の定義に変換する関数（\`issueFieldDefinition\`）のテストです。種類が \`${dataType}\` の Issue field は、\`kind\` を \`${kind}\` とし、書き込める定義になることを確認します。`)
    const input = givenStepSync(`種類が ${dataType} の Issue field がある`, () => ({ name: 'Due', dataType, options: [] }))
    const definition = whenStepSync('Issue field を属性の定義に変換する', () => issueFieldDefinition(input))
    thenStepSync(`kind が ${kind} で、書き込める定義を返す`, () => {
      expect(definition).toStrictEqual({ name: 'Due', source: 'issue_field', kind, writable: true })
    })
  })

  it.for([
    { dataType: 'SINGLE_SELECT', kind: 'single_select' },
    { dataType: 'MULTI_SELECT', kind: 'multi_select' },
  ])('$dataType の Issue field は、kind を $kind にして選択肢を持つ', async ({ dataType, kind }) => {
    await explains(`Issue field を属性の定義に変換する関数（\`issueFieldDefinition\`）のテストです。種類が \`${dataType}\` の Issue field は、\`kind\` を \`${kind}\` とし、選択肢を引き継いだ、書き込める定義になることを確認します。`)
    const input = givenStepSync(`種類が ${dataType} で、選択肢を持つ Issue field がある`, () => ({ name: 'Priority', dataType, options: [{ name: 'High' }] }))
    const definition = whenStepSync('Issue field を属性の定義に変換する', () => issueFieldDefinition(input))
    thenStepSync(`kind が ${kind} で、選択肢を引き継いだ、書き込める定義を返す`, () => {
      expect(definition).toStrictEqual({ name: 'Priority', source: 'issue_field', kind, options: [{ name: 'High' }], writable: true })
    })
  })

  it('対応していない種類の Issue field は、unsupported の書き込めない定義にする', async () => {
    await explains('種類が `USER` の Issue field のテストです。`kind` が `unsupported` で、`writable` が `false` の定義になり、`unsupportedReason` に種類名を入れることを確認します。')
    const input = givenStepSync('種類が USER の Issue field がある', () => ({ name: 'Who', dataType: 'USER', options: [] }))
    const definition = whenStepSync('Issue field を属性の定義に変換する', () => issueFieldDefinition(input))
    thenStepSync('unsupported の書き込めない定義を返し、理由に種類名を入れる', () => {
      expect(definition).toStrictEqual({ name: 'Who', source: 'issue_field', kind: 'unsupported', writable: false, unsupportedReason: 'USER' })
    })
  })
})

describe('issueFieldValueKind', () => {
  it.for([
    { dataType: 'SINGLE_SELECT', kind: 'single_select' },
    { dataType: 'USER', kind: 'unsupported' },
  ])('$dataType の Issue field の値は、$kind になる', async ({ dataType, kind }) => {
    await explains(`Issue field の値の種類を決める関数（\`issueFieldValueKind\`）のテストです。種類が \`${dataType}\` の Issue field の値は、\`${kind}\` になることを確認します。`)
    const input = givenStepSync(`種類が ${dataType} の Issue field がある`, () => dataType)
    const valueKind = whenStepSync('Issue field の値の種類を決める', () => issueFieldValueKind(input))
    thenStepSync(`${kind} を返す`, () => {
      expect(valueKind).toBe(kind)
    })
  })
})

const BOARD_DEFINITIONS: readonly AttributeDefinition[] = [
  { name: 'Area', source: 'project', kind: 'single_select', options: [{ name: 'cli', id: 'OPT_cli' }, { name: 'docs', id: 'OPT_docs' }], writable: true, fieldId: 'PVTSSF_area' },
  { name: 'Tags', source: 'project', kind: 'multi_select', options: [{ name: 'a', id: 'OPT_a' }, { name: 'b', id: 'OPT_b' }], writable: true, fieldId: 'PVTMSF_tags' },
  { name: 'Note', source: 'project', kind: 'text', writable: true, fieldId: 'PVTF_note' },
  { name: 'Points', source: 'project', kind: 'number', writable: true, fieldId: 'PVTF_points' },
  { name: 'Due', source: 'project', kind: 'date', writable: true, fieldId: 'PVTF_due' },
  { name: 'Sprint', source: 'project', kind: 'iteration', options: [{ name: 'Sprint 1', startDate: '2026-11-02', id: 'IT_1' }, { name: 'Sprint 2', startDate: '2026-11-16', id: 'IT_2' }], writable: true, fieldId: 'PVTIF_sprint' },
  { name: 'pecot-status', source: 'project', kind: 'single_select', options: [{ name: 'Ready', id: 'OPT_ready' }], writable: false, fieldId: 'PVTSSF_workflow' },
  { name: 'Status', source: 'project', kind: 'single_select', options: [{ name: 'Todo', id: 'OPT_todo' }], writable: false, fieldId: 'PVTSSF_status' },
  { name: 'Sub-issues progress', source: 'project', kind: 'unsupported', writable: false, unsupportedReason: 'SUB_ISSUES_PROGRESS' },
]

const ISSUE_FIELD_DEFINITIONS: readonly AttributeDefinition[] = [
  { name: 'Priority', source: 'issue_field', kind: 'single_select', options: [{ name: 'High' }, { name: 'Low' }], writable: true, fieldId: '101' },
  { name: 'Effort', source: 'issue_field', kind: 'multi_select', options: [{ name: 'S' }, { name: 'M' }], writable: true, fieldId: '102' },
  { name: 'Note', source: 'issue_field', kind: 'text', writable: true, fieldId: '103' },
  { name: 'Start date', source: 'issue_field', kind: 'date', writable: true, fieldId: '104' },
  { name: 'Size', source: 'issue_field', kind: 'number', writable: true, fieldId: '105' },
]

const BUILTIN_DEFINITIONS: readonly AttributeDefinition[] = [
  { name: 'assignees', source: 'issue', kind: 'users', writable: true },
  { name: 'milestone', source: 'issue', kind: 'milestone', options: [{ name: 'v1', id: '7' }], writable: true },
  { name: 'type', source: 'issue', kind: 'issue_type', options: [{ name: 'Bug' }, { name: 'Task' }], writable: true },
  { name: 'labels', source: 'issue', kind: 'labels', options: [{ name: 'bug' }, { name: 'docs' }], writable: true },
  { name: 'parent', source: 'issue', kind: 'issue_ref', writable: false },
  { name: 'blocked_by', source: 'issue', kind: 'issue_refs', writable: false },
]

const DEFINITIONS = [...BOARD_DEFINITIONS, ...ISSUE_FIELD_DEFINITIONS, ...BUILTIN_DEFINITIONS]

function context(overrides: Partial<AttributeValidationContext> = {}): AttributeValidationContext {
  return { unreadableSources: new Map(), unassignableLogins: new Set(), current: undefined, isOnBoard: true, ...overrides }
}

function validate(inputs: readonly AttributeInput[], overrides: Partial<AttributeValidationContext> = {}, definitions: readonly AttributeDefinition[] = DEFINITIONS): AttributeValidation {
  return validateAttributes(definitions, inputs, context(overrides))
}

function errorsOf(validation: AttributeValidation): readonly AttributeError[] {
  return validation.ok ? [] : validation.errors
}

function writesOf(validation: AttributeValidation): readonly AttributeWrite[] {
  return validation.ok ? validation.writes : []
}

describe('validateAttributes', () => {
  it('定義に存在しない名前は、似た名前を候補にして unknown_attribute にする', async () => {
    await explains('属性の入力を検証する関数（`validateAttributes`）のテストです。定義に存在しない名前（`Aera`）を指定した場合に、`unknown_attribute` のエラーを返し、似た名前（`Area`）を候補に示すことを確認します。')
    const inputs = givenStepSync('定義に存在しない名前 Aera の入力がある', () => [{ name: 'Aera', value: 'cli' }])
    const validation = whenStepSync('属性の入力を検証する', () => validate(inputs))
    thenStepSync('似た名前 Area を候補にした unknown_attribute のエラーを返す', () => {
      expect(validation).toStrictEqual({ ok: false, errors: [{ code: 'unknown_attribute', name: 'Aera', candidates: ['Area'] }] })
    })
  })

  it('source を指定して名前が存在しない場合は、その source の名前だけを候補にする', async () => {
    await explains('名前と `source` を両方指定した場合のテストです。名前が存在しない場合は、指定した `source` の定義の名前だけを候補に示すことを確認します。')
    const inputs = givenStepSync('存在しない名前の入力が、source を project と issue_field にして 1 つずつある', (): readonly (readonly AttributeInput[])[] => [
      [{ name: 'Prioriti', value: 'High', source: 'project' }],
      [{ name: 'Prioriti', value: 'High', source: 'issue_field' }],
    ])
    const errors = whenStepSync('それぞれの入力を検証する', () => inputs.map(input => errorsOf(validate(input))))
    thenStepSync('指定した source の名前だけを候補にする', () => {
      expect(errors).toStrictEqual([
        [{ code: 'unknown_attribute', name: 'Prioriti', source: 'project', candidates: [] }],
        [{ code: 'unknown_attribute', name: 'Prioriti', source: 'issue_field', candidates: ['Priority'] }],
      ])
    })
  })

  it('同じ名前が複数の source に存在し、source を指定していない場合は、候補の source を示して ambiguous_attribute にする', async () => {
    await explains('ボードのフィールドと Issue field が同じ名前（`Note`）を持つ場合のテストです。`source` を指定していなければ、`ambiguous_attribute` のエラーを返し、候補の `source` を示すことを確認します。')
    const inputs = givenStepSync('ボードのフィールドと Issue field の両方にある名前 Note を、source なしで指定する入力がある', () => [{ name: 'Note', value: 'x' }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs)))
    thenStepSync('候補の source を示した ambiguous_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([{ code: 'ambiguous_attribute', name: 'Note', sources: ['project', 'issue_field'] }])
    })
  })

  it('同じ名前が複数の source に存在しても、source を指定した場合は、その定義に書き込む', async () => {
    await explains('ボードのフィールドと Issue field が同じ名前（`Note`）を持つ場合のテストです。`source` を指定すれば、指定した定義への書き込みを作成することを確認します。')
    const inputs = givenStepSync('ボードのフィールドと Issue field の両方にある名前 Note を、source を issue_field にして指定する入力がある', (): readonly AttributeInput[] => [{ name: 'Note', value: 'x', source: 'issue_field' }])
    const writes = whenStepSync('属性の入力を検証する', () => writesOf(validate(inputs)))
    thenStepSync('指定した定義への書き込みを返す', () => {
      expect(writes).toStrictEqual([
        { name: 'Note', source: 'issue_field', kind: 'text', before: JSON_NULL, after: 'x', target: { source: 'issue_field', fieldId: '103', value: 'x' } },
      ])
    })
  })

  it('同じ属性を入力に 2 回指定した場合は、ambiguous_attribute を 1 つだけ返す', async () => {
    await explains('同じ属性（`Area`）を 2 回指定した場合のテストです。`ambiguous_attribute` のエラーを 1 つだけ返し、重複を示すヒントを付けることを確認します。')
    const inputs = givenStepSync('同じ属性 Area を 2 回指定する入力がある', (): readonly AttributeInput[] => [{ name: 'Area', value: 'cli' }, { name: 'Area', value: 'docs', source: 'project' }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs)))
    thenStepSync('重複を示すヒントを付けた ambiguous_attribute のエラーを 1 つだけ返す', () => {
      expect(errors).toStrictEqual([
        { code: 'ambiguous_attribute', name: 'Area', source: 'project', sources: ['project'], hint: 'the attribute is given more than once' },
      ])
    })
  })

  it.for([
    { name: 'pecot-status', hint: 'move the issue with projects_write (method update_project_item) after board_check' },
    { name: 'Status', hint: 'move the issue with projects_write (method update_project_item) after board_check' },
  ])('ボードの列 $name は、projects_write を案内して read_only_attribute にする', async ({ name, hint }) => {
    await explains(`ボードの列を属性として指定した場合のテストです。${name}は書き込めないため、\`read_only_attribute\` のエラーを返し、\`projects_write\` で移動するよう案内することを確認します。`)
    const inputs = givenStepSync(`ボードの列 ${name} に値 Ready を指定する入力がある`, () => [{ name, value: 'Ready' }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs)))
    thenStepSync('projects_write で移動するよう案内した read_only_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([{ code: 'read_only_attribute', name, source: 'project', hint }])
    })
  })

  it.for([
    { name: 'parent', value: 'acme/demo/3', hint: 'set the parent with parent_owner, parent_repo and parent_issue_number, written by issue_write or sub_issue_write' },
    { name: 'blocked_by', value: ['acme/demo/4'], hint: 'change blocked_by with issue_dependency_write after issue_dependency_check' },
  ])('$name は、代わりのツールを案内して read_only_attribute にする', async ({ name, value, hint }) => {
    await explains(`親と前提を属性として指定した場合のテストです。${name}は書き込めないため、\`read_only_attribute\` のエラーを返し、代わりに使うツールを案内することを確認します。`)
    const inputs = givenStepSync(`書き込めない属性 ${name} を指定する入力がある`, () => [{ name, value }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs)))
    thenStepSync('代わりに使うツールを案内した read_only_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([{ code: 'read_only_attribute', name, source: 'issue', hint }])
    })
  })

  it('unsupported の定義は、read_only ではなく、GitHub の種類を示して unsupported_attribute にする', async () => {
    await explains('対応していない種類のフィールドを指定した場合のテストです。`read_only_attribute` ではなく `unsupported_attribute` のエラーを返し、GitHub の種類を示すことを確認します。')
    const inputs = givenStepSync('対応していない種類のフィールド Sub-issues progress を指定する入力がある', () => [{ name: 'Sub-issues progress', value: 'x' }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs)))
    thenStepSync('GitHub の種類を示した unsupported_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([
        { code: 'unsupported_attribute', name: 'Sub-issues progress', source: 'project', hint: 'GitHub type SUB_ISSUES_PROGRESS is not supported' },
      ])
    })
  })

  it('ボードに追加されていない Issue のボードのフィールドは、projects_write を案内して not_on_board にする', async () => {
    await explains('ボードに追加されていない Issue に、ボードのフィールドと Issue field を指定した場合のテストです。ボードのフィールドだけ `not_on_board` のエラーを返し、`projects_write` で追加するよう案内することを確認します。')
    const inputs = givenStepSync('ボードに追加されていない Issue に、ボードのフィールドと Issue field を指定する入力がある', () => [{ name: 'Area', value: 'cli' }, { name: 'Priority', value: 'High' }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs, { isOnBoard: false })))
    thenStepSync('ボードのフィールドだけ、projects_write で追加するよう案内した not_on_board のエラーを返す', () => {
      expect(errors).toStrictEqual([
        { code: 'not_on_board', name: 'Area', source: 'project', hint: 'add the issue to the board with projects_write (method add_project_item)' },
      ])
    })
  })

  it('取得できなかった source の名前は、unknown ではなく、理由を示して unreadable_attribute にする', async () => {
    await explains('Issue fields を取得できなかった場合のテストです。定義に存在しない名前でも、`unknown_attribute` ではなく `unreadable_attribute` のエラーを返し、取得できなかった理由を示すことを確認します。')
    const unreadableSources = givenStepSync('Issue fields を取得できず、定義に存在しない名前 Risk を指定する入力がある', () => new Map<AttributeSource, string>([['issue_field', 'Issue fields are not enabled']]))
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate([{ name: 'Risk', value: 'High' }], { unreadableSources })))
    thenStepSync('取得できなかった理由を示した unreadable_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([
        { code: 'unreadable_attribute', name: 'Risk', source: 'issue_field', hint: 'Issue fields are not enabled' },
      ])
    })
  })

  it('source を指定し、その source を取得できた場合は、ほかの source を取得できなくても unknown_attribute にする', async () => {
    await explains('Issue fields を取得できず、`source` に `project` を指定した場合のテストです。指定した `source` は取得できているため、`unreadable_attribute` ではなく `unknown_attribute` のエラーを返すことを確認します。')
    const unreadableSources = givenStepSync('Issue fields を取得できず、source を project にして名前 Risk を指定する入力がある', () => new Map<AttributeSource, string>([['issue_field', 'Issue fields are not enabled']]))
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate([{ name: 'Risk', value: 'High', source: 'project' }], { unreadableSources })))
    thenStepSync('unknown_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([
        { code: 'unknown_attribute', name: 'Risk', source: 'project', candidates: [] },
      ])
    })
  })

  it.for([
    { name: 'fieldId の無い定義', definition: { name: 'Note', source: 'project', kind: 'text', writable: true }, value: 'x' },
    { name: '選択肢の id の無い定義', definition: { name: 'Area', source: 'project', kind: 'single_select', options: [{ name: 'cli' }], writable: true, fieldId: 'F' }, value: 'cli' },
    { name: 'マイルストーンの番号の無い定義', definition: { name: 'milestone', source: 'issue', kind: 'milestone', options: [{ name: 'v1' }], writable: true }, value: 'v1' },
  ] satisfies readonly { name: string, definition: AttributeDefinition, value: AttributeValue }[])('$name へ書き込むと、unreadable_attribute にする', async ({ name, definition, value }) => {
    await explains(`ID が存在しない定義への書き込みのテストです。${name}へ書き込むと、\`unreadable_attribute\` のエラーを返し、理由として \`the definition has no ID\` を示すことを確認します。`)
    const definitions = givenStepSync(`${name}がある`, () => [definition])
    const errors = whenStepSync('その定義へ書き込む入力を検証する', () => errorsOf(validate([{ name: definition.name, value }], {}, definitions)))
    thenStepSync('理由として the definition has no ID を示した unreadable_attribute のエラーを返す', () => {
      expect(errors).toStrictEqual([
        { code: 'unreadable_attribute', name: definition.name, source: definition.source, hint: 'the definition has no ID' },
      ])
    })
  })

  it.for([
    { name: 'text に数', attribute: 'Note', source: 'project', value: 3, expected: 'string' },
    { name: 'number に文字列', attribute: 'Points', source: 'project', value: '3', expected: 'number' },
    { name: 'number に NaN', attribute: 'Points', source: 'project', value: NaN, expected: 'number' },
    { name: 'number に Infinity', attribute: 'Points', source: 'project', value: Infinity, expected: 'number' },
    { name: 'date に実在しない日', attribute: 'Due', source: 'project', value: '2026-02-30', expected: 'YYYY-MM-DD' },
    { name: 'date に別の形', attribute: 'Due', source: 'project', value: '2026/11/24', expected: 'YYYY-MM-DD' },
    { name: 'single_select に大文字違い', attribute: 'Area', source: 'project', value: 'CLI', expected: 'one of: cli, docs' },
    { name: 'single_select に配列', attribute: 'Priority', source: 'issue_field', value: ['High'], expected: 'one of: High, Low' },
    { name: 'multi_select に無い名前', attribute: 'Tags', source: 'project', value: ['a', 'c'], expected: 'list of: a, b' },
    { name: 'multi_select に重複', attribute: 'Tags', source: 'project', value: ['a', 'a'], expected: 'list of: a, b' },
    { name: 'multi_select に文字列', attribute: 'Effort', source: 'issue_field', value: 'S', expected: 'list of: S, M' },
    { name: 'labels に無い名前', attribute: 'labels', source: 'issue', value: ['wontfix'], expected: 'list of: bug, docs' },
    { name: 'iteration に無い名前', attribute: 'Sprint', source: 'project', value: 'Sprint 3', expected: 'iteration name or start date: Sprint 1 (2026-11-02), Sprint 2 (2026-11-16)' },
    { name: 'milestone に無い名前', attribute: 'milestone', source: 'issue', value: 'v2', expected: 'one of: v1' },
    { name: 'type に無い名前', attribute: 'type', source: 'issue', value: 'Epic', expected: 'one of: Bug, Task' },
    { name: 'users に文字列', attribute: 'assignees', source: 'issue', value: 'alice', expected: 'assignable logins' },
    { name: 'users に空の名前', attribute: 'assignees', source: 'issue', value: [''], expected: 'assignable logins' },
  ] satisfies readonly { name: string, attribute: string, source: AttributeSource, value: AttributeValue, expected: string }[])('$name を渡すと、取りうる値を示して invalid_value にする', async ({ name, attribute, source, value, expected }) => {
    await explains(`属性に合わない値を渡した場合のテストです。${name}を渡すと、\`invalid_value\` のエラーとなり、指定できる値（\`expected\`）が示されることを確認します。`)
    const inputs = givenStepSync(`${name}を渡す入力がある`, () => [{ name: attribute, value, source }])
    const errors = whenStepSync('属性の入力を検証する', () => errorsOf(validate(inputs)))
    thenStepSync('指定できる値を示した invalid_value のエラーを返す', () => {
      expect(errors).toStrictEqual([{ code: 'invalid_value', name: attribute, source, value, expected }])
    })
  })

  it('担当者にできないログイン名を指定した場合は、その名前を示して invalid_value にする', async () => {
    await explains('担当者にできないログイン名を指定した場合のテストです。`invalid_value` のエラーを返し、担当者にできない名前（`ghost`）を示すことを確認します。')
    const unassignableLogins = givenStepSync('担当者にできないログイン名 ghost がある', () => new Set(['ghost']))
    const errors = whenStepSync('担当者に alice と ghost を指定して、属性の入力を検証する', () => errorsOf(validate([{ name: 'assignees', value: ['alice', 'ghost'] }], { unassignableLogins })))
    thenStepSync('担当者にできない名前を示した invalid_value のエラーを返す', () => {
      expect(errors).toStrictEqual([
        { code: 'invalid_value', name: 'assignees', source: 'issue', value: ['alice', 'ghost'], expected: 'assignable logins', hint: 'not assignable: ghost' },
      ])
    })
  })

  it('閏年の 2 月 29 日は、有効な日付として受け付ける', async () => {
    await explains('閏年の 2 月 29 日（`2028-02-29`）を日付のフィールドに指定した場合のテストです。エラーにならず、書き込みを作成することを確認します。')
    const inputs = givenStepSync('日付のフィールドに閏年の 2 月 29 日を指定する入力がある', () => [{ name: 'Due', value: '2028-02-29' }])
    const writes = whenStepSync('属性の入力を検証する', () => writesOf(validate(inputs)))
    thenStepSync('エラーにならず、書き込みを作成する', () => {
      expect(writes.map(write => write.after)).toStrictEqual(['2028-02-29'])
    })
  })

  it('不正な入力が複数ある場合は、すべての理由を返し、書き込む予定は返さない', async () => {
    await explains('正しい入力と不正な入力が混在する場合のテストです。不正な入力すべての理由（`unknown_attribute`・`invalid_value`・`read_only_attribute`）を入力の順に返し、書き込みの予定は返さないことを確認します。')
    const inputs = givenStepSync('正しい入力と、不正な入力が混在している', () => [
      { name: 'Area', value: 'cli' },
      { name: 'Aera', value: 'cli' },
      { name: 'Points', value: 'many' },
      { name: 'parent', value: 'acme/demo/1' },
    ])
    const validation = whenStepSync('属性の入力を検証する', () => validate(inputs))
    thenStepSync('不正な入力すべての理由を入力の順に返し、書き込みの予定は返さない', () => {
      expect(validation.ok).toBe(false)
      expect(validation).not.toHaveProperty('writes')
      expect(errorsOf(validation).map(error => [error.code, error.name])).toStrictEqual([
        ['unknown_attribute', 'Aera'],
        ['invalid_value', 'Points'],
        ['read_only_attribute', 'parent'],
      ])
    })
  })

  it('issue_check の create のように現在の値が存在しない場合は、null の入力を書き込まず無視する', async () => {
    await explains('Issue を作成するときの、現在の値が存在しない場合のテストです。`null` を指定した属性は書き込まず、書き込みの予定が空になることを確認します。')
    const inputs = givenStepSync('現在の値が存在せず、null を指定する入力がある', () => [{ name: 'Area', value: JSON_NULL }, { name: 'labels', value: JSON_NULL }])
    const validation = whenStepSync('属性の入力を検証する', () => validate(inputs))
    thenStepSync('何も書き込まず、書き込みの予定が空になる', () => {
      expect(validation).toStrictEqual({ ok: true, writes: [] })
    })
  })

  it('issue_check の update で null を指定した場合は、現在の値を外す書き込みにする', async () => {
    await explains('Issue を編集するときに、値を持つ属性へ `null` を指定した場合のテストです。ボードのフィールド・Issue field・組み込みの機能のそれぞれで、現在の値を外す書き込みになることを確認します。')
    const current = givenStepSync('値を持つボードのフィールド・Issue field・組み込みの機能がある', (): readonly AttributeReading[] => [
      { name: 'Area', source: 'project', kind: 'single_select', value: 'cli' },
      { name: 'Priority', source: 'issue_field', kind: 'single_select', value: 'High' },
      { name: 'assignees', source: 'issue', kind: 'users', value: ['alice'] },
      { name: 'labels', source: 'issue', kind: 'labels', value: ['bug'] },
      { name: 'milestone', source: 'issue', kind: 'milestone', value: 'v1' },
      { name: 'type', source: 'issue', kind: 'issue_type', value: 'Bug' },
    ])
    const writes = whenStepSync('すべてに null を指定して、属性の入力を検証する', () => writesOf(validate(current.map(reading => ({ name: reading.name, value: JSON_NULL })), { current })))
    thenStepSync('現在の値を外す書き込みを返す', () => {
      expect(writes.map(write => [write.name, write.before, write.after, write.target])).toStrictEqual([
        ['Area', 'cli', JSON_NULL, { source: 'project', fieldId: 'PVTSSF_area', value: JSON_NULL }],
        ['Priority', 'High', JSON_NULL, { source: 'issue_field', fieldId: '101', value: JSON_NULL }],
        ['assignees', ['alice'], JSON_NULL, { source: 'issue', write: { key: 'assignees', value: [] } }],
        ['labels', ['bug'], JSON_NULL, { source: 'issue', write: { key: 'labels', value: [] } }],
        ['milestone', 'v1', JSON_NULL, { source: 'issue', write: { key: 'milestone', value: JSON_NULL } }],
        ['type', 'Bug', JSON_NULL, { source: 'issue', write: { key: 'type', value: JSON_NULL } }],
      ])
    })
  })

  it('issue_check の update で null を指定しても、現在の値が存在しない場合は書き込まない', async () => {
    await explains('Issue を編集するときに、現在の値が存在しない属性へ `null` を指定した場合のテストです。書き込みの予定が空になることを確認します。')
    const inputs = givenStepSync('現在の値が存在しない属性に null を指定する入力がある', () => [{ name: 'Area', value: JSON_NULL }])
    const validation = whenStepSync('現在の値が空のまま、属性の入力を検証する', () => validate(inputs, { current: [] }))
    thenStepSync('書き込みの予定が空になる', () => {
      expect(validation).toStrictEqual({ ok: true, writes: [] })
    })
  })

  it('空の配列は、値を外す指定と同じように扱う', async () => {
    await explains('複数選択のフィールドへ空の配列を指定した場合のテストです。現在の値があれば `null` への書き込みを作成し、現在の値がなければ何も書き込まないことを確認します。')
    const current = givenStepSync('値 a を持つ複数選択のフィールドがある', (): readonly AttributeReading[] => [{ name: 'Tags', source: 'project', kind: 'multi_select', value: ['a'] }])
    const results = whenStepSync('空の配列を指定して、現在の値がある場合と、ない場合を検証する', () => ({
      withCurrent: writesOf(validate([{ name: 'Tags', value: [] }], { current })),
      withoutCurrent: validate([{ name: 'labels', value: [] }]),
    }))
    thenStepSync('現在の値があれば null への書き込みを返し、なければ何も書き込まない', () => {
      expect(results.withCurrent).toStrictEqual([
        { name: 'Tags', source: 'project', kind: 'multi_select', before: ['a'], after: JSON_NULL, target: { source: 'project', fieldId: 'PVTMSF_tags', value: JSON_NULL } },
      ])
      expect(results.withoutCurrent).toStrictEqual({ ok: true, writes: [] })
    })
  })

  it('issue_check の update で現在の値と同じ値を指定した場合は、書き込まない', async () => {
    await explains('Issue を編集するときに、現在の値と同じ値を指定した場合のテストです。書き込みの予定が空になることを確認します。')
    const current = givenStepSync('値を持つテキストと数のフィールドがある', (): readonly AttributeReading[] => [
      { name: 'Note', source: 'project', kind: 'text', value: 'x' },
      { name: 'Points', source: 'project', kind: 'number', value: 3 },
    ])
    const validation = whenStepSync('現在の値と同じ値を指定して、属性の入力を検証する', () => validate([{ name: 'Note', value: 'x', source: 'project' }, { name: 'Points', value: 3 }], { current }))
    thenStepSync('書き込みの予定が空になる', () => {
      expect(validation).toStrictEqual({ ok: true, writes: [] })
    })
  })

  it.for([
    { name: 'multi_select', attribute: 'Tags', kind: 'multi_select', before: ['a', 'b'], after: ['b', 'a'] },
    { name: 'labels', attribute: 'labels', kind: 'labels', before: ['bug', 'docs'], after: ['docs', 'bug'] },
    { name: 'users', attribute: 'assignees', kind: 'users', before: ['alice', 'bob'], after: ['bob', 'alice'] },
  ] satisfies readonly { name: string, attribute: string, kind: AttributeKind, before: readonly string[], after: readonly string[] }[])('$name は集合として比較し、順序だけが違う場合は書き込まない', async ({ name, attribute, kind, before, after }) => {
    await explains(`現在の値と入力の値を比較するテストです。${name}の要素の順序だけが違う場合は、書き込みを作成しないことを確認します。`)
    const reading = givenStepSync(`要素 ${before.join('・')} を持つ ${name} の現在の値がある`, (): AttributeReading => ({ name: attribute, source: attribute === 'Tags' ? 'project' : 'issue', kind, value: before }))
    const validation = whenStepSync('順序だけを入れ替えた値を指定して、属性の入力を検証する', () => validate([{ name: attribute, value: after }], { current: [reading] }))
    thenStepSync('書き込みを作成しない', () => {
      expect(validation).toStrictEqual({ ok: true, writes: [] })
    })
  })

  it('集合の要素が変わる場合は、変更前と変更後の値を持つ書き込みにする', async () => {
    await explains('ラベルに要素を追加する場合のテストです。変更前の値と変更後の値を持つ書き込みを作成することを確認します。')
    const current = givenStepSync('ラベル bug を持つ現在の値がある', (): readonly AttributeReading[] => [{ name: 'labels', source: 'issue', kind: 'labels', value: ['bug'] }])
    const writes = whenStepSync('ラベル docs を追加して、属性の入力を検証する', () => writesOf(validate([{ name: 'labels', value: ['bug', 'docs'] }], { current })))
    thenStepSync('変更前と変更後の値を持つ書き込みを返す', () => {
      expect(writes).toStrictEqual([
        { name: 'labels', source: 'issue', kind: 'labels', before: ['bug'], after: ['bug', 'docs'], target: { source: 'issue', write: { key: 'labels', value: ['bug', 'docs'] } } },
      ])
    })
  })

  it('iteration を開始日で指定した場合は、一致する名前の iteration へ書き込む', async () => {
    await explains('iteration のフィールドに開始日（`2026-11-16`）を指定した場合のテストです。開始日が一致する iteration（`Sprint 2`）を探し、その ID で書き込みを作成することを確認します。')
    const inputs = givenStepSync('iteration のフィールドに開始日 2026-11-16 を指定する入力がある', () => [{ name: 'Sprint', value: '2026-11-16' }])
    const writes = whenStepSync('属性の入力を検証する', () => writesOf(validate(inputs)))
    thenStepSync('開始日が一致する Sprint 2 の ID で書き込みを返す', () => {
      expect(writes).toStrictEqual([
        { name: 'Sprint', source: 'project', kind: 'iteration', before: JSON_NULL, after: 'Sprint 2', target: { source: 'project', fieldId: 'PVTIF_sprint', value: { iterationId: 'IT_2' } } },
      ])
    })
  })

  it('iteration を開始日で指定しても、現在の値と同じ iteration の場合は書き込まない', async () => {
    await explains('iteration のフィールドに開始日を指定し、一致する iteration が現在の値と同じ場合のテストです。書き込みの予定が空になることを確認します。')
    const current = givenStepSync('iteration が Sprint 2 の現在の値がある', (): readonly AttributeReading[] => [{ name: 'Sprint', source: 'project', kind: 'iteration', value: 'Sprint 2' }])
    const validation = whenStepSync('Sprint 2 の開始日を指定して、属性の入力を検証する', () => validate([{ name: 'Sprint', value: '2026-11-16' }], { current }))
    thenStepSync('書き込みの予定が空になる', () => {
      expect(validation).toStrictEqual({ ok: true, writes: [] })
    })
  })

  it('ボードのフィールドは、種類ごとの形の値と選択肢の ID で書き込む', async () => {
    await explains('ボードのフィールドへの書き込みのテストです。単一選択・複数選択・テキスト・数・日付・iteration のそれぞれで、種類に応じた形の値と選択肢の ID を持つ書き込みを作成することを確認します。')
    const inputs = givenStepSync('ボードの 6 種類のフィールドへの入力がある', (): readonly AttributeInput[] => [
      { name: 'Area', value: 'docs' },
      { name: 'Tags', value: ['b', 'a'] },
      { name: 'Note', value: 'memo', source: 'project' },
      { name: 'Points', value: 2.5 },
      { name: 'Due', value: '2026-12-01' },
      { name: 'Sprint', value: 'Sprint 1' },
    ])
    const writes = whenStepSync('属性の入力を検証する', () => writesOf(validate(inputs)))
    thenStepSync('種類に応じた形の値と選択肢の ID を持つ書き込みを返す', () => {
      expect(writes.map(write => write.target)).toStrictEqual([
        { source: 'project', fieldId: 'PVTSSF_area', value: { singleSelectOptionId: 'OPT_docs' } },
        { source: 'project', fieldId: 'PVTMSF_tags', value: { multiSelectOptionIds: ['OPT_b', 'OPT_a'] } },
        { source: 'project', fieldId: 'PVTF_note', value: { text: 'memo' } },
        { source: 'project', fieldId: 'PVTF_points', value: { number: 2.5 } },
        { source: 'project', fieldId: 'PVTF_due', value: { date: '2026-12-01' } },
        { source: 'project', fieldId: 'PVTIF_sprint', value: { iterationId: 'IT_1' } },
      ])
    })
  })

  it('Issue field は、選択肢も名前のまま書き込む', async () => {
    await explains('Issue field への書き込みのテストです。選択肢の ID に変換せず、入力した名前や値のまま書き込みを作成することを確認します。')
    const inputs = givenStepSync('Issue field の 5 種類のフィールドへの入力がある', (): readonly AttributeInput[] => [
      { name: 'Priority', value: 'High' },
      { name: 'Effort', value: ['S', 'M'] },
      { name: 'Note', value: 'memo', source: 'issue_field' },
      { name: 'Start date', value: '2026-11-24' },
      { name: 'Size', value: 5 },
    ])
    const writes = whenStepSync('属性の入力を検証する', () => writesOf(validate(inputs)))
    thenStepSync('選択肢の ID に変換せず、名前や値のまま書き込みを返す', () => {
      expect(writes.map(write => write.target)).toStrictEqual([
        { source: 'issue_field', fieldId: '101', value: 'High' },
        { source: 'issue_field', fieldId: '102', value: ['S', 'M'] },
        { source: 'issue_field', fieldId: '103', value: 'memo' },
        { source: 'issue_field', fieldId: '104', value: '2026-11-24' },
        { source: 'issue_field', fieldId: '105', value: 5 },
      ])
    })
  })

  it('組み込みの機能は、REST の本文のキーと値で書き込み、マイルストーンは番号にする', async () => {
    await explains('担当者・マイルストーン・Issue type・ラベルへの書き込みのテストです。REST API の本文のキーと値の形で書き込みを作成し、マイルストーンは名前ではなく番号にすることを確認します。')
    const inputs = givenStepSync('担当者・マイルストーン・Issue type・ラベルへの入力がある', (): readonly AttributeInput[] => [
      { name: 'assignees', value: ['alice'] },
      { name: 'milestone', value: 'v1' },
      { name: 'type', value: 'Task' },
      { name: 'labels', value: ['docs'] },
    ])
    const writes = whenStepSync('属性の入力を検証する', () => writesOf(validate(inputs)))
    thenStepSync('REST の本文のキーと値の形で書き込みを返し、マイルストーンは番号にする', () => {
      expect(writes.map(write => write.target)).toStrictEqual([
        { source: 'issue', write: { key: 'assignees', value: ['alice'] } },
        { source: 'issue', write: { key: 'milestone', value: 7 } },
        { source: 'issue', write: { key: 'type', value: 'Task' } },
        { source: 'issue', write: { key: 'labels', value: ['docs'] } },
      ])
    })
  })
})

describe('ATTRIBUTE_HANDLERS', () => {
  it('書き込める kind のすべてに、書き込みの処理を持つ', async () => {
    await explains('書き込みの処理の一覧（`ATTRIBUTE_HANDLERS`）のテストです。書き込める `kind` のすべてが、処理を持つことを確認します。')
    const handlers = givenStepSync('書き込みの処理の一覧がある', () => ATTRIBUTE_HANDLERS)
    const kinds = whenStepSync('処理を持つ kind を並べる', () => Object.keys(handlers).toSorted(compareCodePoints))
    thenStepSync('書き込める kind のすべてが処理を持つ', () => {
      expect(kinds).toStrictEqual(['date', 'issue_type', 'iteration', 'labels', 'milestone', 'multi_select', 'number', 'single_select', 'text', 'users'])
    })
  })
})
