/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { isLegacyWorkflowFieldName, planConfigMove, planWorkflowField } from '../migration.js'

testFeature('PW-MCP-PROJECT_CHECK')

describe('planWorkflowField', () => {
  it.for([
    { name: 'pecot-status だけ', fields: ['Title', 'pecot-status'], expected: { kind: 'current', use: 'pecot-status' } },
    { name: 'pecot-workflow-<s> だけ', fields: ['Status', 'pecot-workflow-acme'], expected: { kind: 'rename', use: 'pecot-status', from: 'pecot-workflow-acme' } },
    { name: '両方', fields: ['pecot-workflow-acme', 'pecot-status'], expected: { kind: 'both', use: 'pecot-status', legacy: 'pecot-workflow-acme' } },
    { name: 'どちらも存在しない', fields: ['Status', 'pecot-workflow-'], expected: { kind: 'create', use: 'pecot-status' } },
  ])('$name のボードでは、決まった扱いを返す', async ({ fields, expected }) => {
    await explains(`ボードのフィールドの一覧から、ワークフロー用のフィールドの扱いを決める、\`planWorkflowField\` のテストです。フィールドが \`${JSON.stringify(fields)}\` の場合に、\`kind\` が \`${expected.kind}\` の扱いを返すことを確認します。`)
    const names = givenStepSync(`フィールド ${JSON.stringify(fields)} を持つボードがある`, () => fields)
    const plan = whenStepSync('ワークフロー用のフィールドの扱いを決める', () => planWorkflowField(names))
    thenStepSync(`${expected.kind} の扱いを返す`, () => {
      expect(plan).toEqual(expected)
    })
  })
})

describe('isLegacyWorkflowFieldName', () => {
  it.for([
    { name: 'pecot-workflow-acme', expected: true },
    { name: 'pecot-workflow-', expected: false },
    { name: 'pecot-status', expected: false },
  ])('$name は、旧い名前かを $expected で返す', async ({ name, expected }) => {
    await explains(`フィールド名が旧い名前（\`pecot-workflow-\` に続けて名前を付けた形）かどうかを判定する、\`isLegacyWorkflowFieldName\` のテストです。\`${name}\` を渡した場合に、\`${String(expected)}\` を返すことを確認します。`)
    const fieldName = givenStepSync(`フィールド名 ${name} がある`, () => name)
    const isLegacy = whenStepSync('旧い名前かを判定する', () => isLegacyWorkflowFieldName(fieldName))
    thenStepSync(`${String(expected)} を返す`, () => {
      expect(isLegacy).toBe(expected)
    })
  })
})

function entry(fileName: string, number = 3, owner = 'acme') {
  return { fileName, host: 'github.com', owner, number }
}

describe('planConfigMove', () => {
  it.for([
    { name: '旧い名前のファイルと、別の番号のファイルがある', entries: [entry('github.com_acme_board_acme.json'), entry('other.json', 4)], existing: ['github.com_acme_board_acme.json'] },
    { name: '標準の名前のファイルだけがある', entries: [entry('github.com_acme_3.json')], existing: ['github.com_acme_3.json'] },
    { name: '別の名前のファイル 2 つと標準の名前のファイルがある', entries: [entry('team.json'), entry('board.json'), entry('github.com_acme_3.json')], existing: ['board.json', 'github.com_acme_3.json', 'team.json'] },
    { name: '所有者の大文字と小文字だけが異なるファイルがある', entries: [entry('github.com_Acme_3.json', 3, 'Acme')], existing: ['github.com_Acme_3.json'] },
    { name: '所有者が異なるファイルだけがある', entries: [entry('x.json', 3, 'other')], existing: [] },
  ])('$name とき、標準の名前と、そのボードの設定ファイルを名前順に返す', async ({ name, entries, existing }) => {
    await explains(`ボードの設定ファイルの名前と、今ある設定ファイルを求める \`planConfigMove\` のテストです。${name}場合に、標準の名前（\`github.com_acme_3.json\`）と、同じボードの設定ファイルだけを返すことを確認します。`)
    const files = givenStepSync(name, () => entries)
    const plan = whenStepSync('ボードの設定ファイルを求める', () => planConfigMove({ host: 'github.com', owner: 'acme', number: 3 }, files))
    thenStepSync('標準の名前と、今ある設定ファイルの名前を返す', () => {
      expect(plan).toEqual({ to: 'github.com_acme_3.json', existing, conflict: undefined })
    })
  })

  it('標準の名前のファイルが別のボードを指していると、そのボードの設定ファイルに含めず、別のボードのファイルとして返す', async () => {
    await explains('ボードの設定ファイルの名前と、今ある設定ファイルを求める `planConfigMove` のテストです。標準の名前のファイルが別の番号のボードを指している場合に、そのファイルを `existing` に含めず、`conflict` として返すことを確認します。')
    const other = givenStepSync('標準の名前で、別の番号のボードを指すファイルがある', () => entry('github.com_acme_3.json', 5))
    const plan = whenStepSync('ボードの設定ファイルを求める', () => planConfigMove({ host: 'github.com', owner: 'acme', number: 3 }, [other]))
    thenStepSync('そのファイルを、別のボードのファイルとして返す', () => {
      expect(plan).toEqual({ to: 'github.com_acme_3.json', existing: [], conflict: other })
    })
  })
})
