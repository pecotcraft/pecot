import { calculateParametersHash, calculateRetryHash, calculateTestCaseHash } from '@allurereport/core-api'
import { describe, expect, it } from 'vitest'

import { scenarioIdentity } from '../../src/domain/scenario-identity.js'
import type { IdentifiedResult } from '../../src/domain/scenario-identity.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

function result(name: string, tags: readonly string[], testCaseId?: string): IdentifiedResult {
  return {
    fullName: `sample:features/order-cancel.feature#${name}`,
    ...(testCaseId !== undefined && { testCaseId }),
    labels: [{ name: 'feature', value: '@scenario-other-001' }, ...tags.map(tag => ({ name: 'tag', value: tag }))],
    parameters: [{ name: '数', value: '1' }, { name: 'commit', value: 'c0ffee', excluded: true }],
  }
}

describe('scenarioIdentity', () => {
  it('名前を変更したシナリオにも、変更前と同じ testCaseId と機能のタグを返す', async () => {
    await explains('シナリオの識別子から Allure の ID を計算する処理のテストです。名前が異なり、識別子が同じ 2 つの結果で、`testCaseId` が一致することを確認します。機能のタグが、識別子のファイル名の部分になることも確認します。')
    const [before, after] = givenStepSync('識別子が同じで、名前が異なる 2 つの結果がある', () => ['在庫を戻す', '在庫の数を 1 つ戻す'].map(name => result(name, ['@component', '@scenario-order-cancel-001'])))
    const identities = whenStepSync('2 つの結果の ID を計算する', () => [before, after].map(item => item === undefined ? undefined : scenarioIdentity(item)))
    thenStepSync('testCaseId と機能のタグが一致する', () => {
      expect(identities[0]?.testCaseId).toMatch(/^[0-9a-f]{32}$/)
      expect(identities[1]?.testCaseId).toBe(identities[0]?.testCaseId)
      expect(identities.map(identity => identity?.featureTag)).toEqual([{ name: 'tag', value: '@feature-order-cancel' }, { name: 'tag', value: '@feature-order-cancel' }])
    })
  })

  it.for([
    { title: 'testCaseId のある結果', testCaseId: 'name-based' },
    { title: 'testCaseId の無い結果', testCaseId: undefined },
  ])('$title の historyId を、識別子を付与する前の履歴のキーにする', async ({ testCaseId }) => {
    await explains('識別子を付与する前の履歴を引き継ぐ処理のテストです。`historyId` が、識別子を使用しないときに Allure が計算する履歴のキーと一致することを確認します。')
    const item = givenStepSync('識別子のある結果がある', () => result('在庫を戻す', ['@scenario-order-cancel-001'], testCaseId))
    const identity = whenStepSync('結果の ID を計算する', () => scenarioIdentity(item))
    thenStepSync('Allure が名前から計算するキーと一致する', () => {
      expect(identity?.historyId).toBe(calculateRetryHash({ testCaseHash: calculateTestCaseHash(testCaseId, item.fullName), parametersHash: calculateParametersHash([{ name: '数', value: '1' }]) }))
    })
  })

  it('識別子のタグが無い結果には、undefined を返す', async () => {
    await explains('識別子の無い結果のテストです。タグに `@scenario-<ファイル名>-<番号>` の形の値が無いときに、`undefined` を返すことを確認します。タグ以外のラベルの値は使用しません。')
    const item = givenStepSync('識別子の形ではないタグだけの結果がある', () => result('在庫を戻す', ['@component', '@scenario-order-cancel']))
    const identity = whenStepSync('結果の ID を計算する', () => scenarioIdentity(item))
    thenStepSync('undefined になる', () => {
      expect(identity).toBeUndefined()
    })
  })
})
