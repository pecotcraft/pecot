/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { scenarioIdentity } from '../../src/domain/scenario-identity.js'
import type { IdentifiedResult } from '../../src/domain/scenario-identity.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

function result(name: string, tags: readonly string[]): IdentifiedResult {
  return {
    fullName: `sample:features/order-cancel.feature#${name}`,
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

  it('開発ツールのシナリオには、project・適用する範囲・機能を含む機能のタグを返す', async () => {
    await explains('開発ツールのシナリオの識別子のテストです。機能のタグの値が、識別子から番号を除いたものと同じことを確認します。')
    const item = givenStepSync('開発ツールの識別子を付与した結果がある', () => result('版を更新する', ['@DOCS_SITE-SCREEN-DOCS_SITE-001', '@component', '@DOCS_SITE-SCREEN-DOCS_SITE-001-002']))
    const identity = whenStepSync('結果の ID を計算する', () => scenarioIdentity(item))
    thenStepSync('機能のタグが、番号を除いた識別子になる', () => {
      expect(identity?.featureTag).toEqual({ name: 'tag', value: '@DOCS_SITE-SCREEN-DOCS_SITE' })
    })
  })

  // key は、識別子の無い結果から Allure 3.33.0 が作成した history.jsonl のキー
  it.for([
    { title: 'testCaseId のある結果', testCaseId: '13e285d21641041ae6187ce94e079e94', key: '10030629f6bf81df16ae8fcdff937e79.d41d8cd98f00b204e9800998ecf8427e' },
    { title: 'testCaseId の無い結果', testCaseId: undefined, key: '13e285d21641041ae6187ce94e079e94.d41d8cd98f00b204e9800998ecf8427e' },
  ])('$title の historyId を、識別子を付与する前の履歴のキーにする', async ({ testCaseId, key }) => {
    await explains('識別子を付与する前の履歴を引き継ぐ処理のテストです。`historyId` が、同じ名前で識別子の無い結果から Allure が作成した履歴のキーと一致することを確認します。')
    const item = givenStepSync('識別子のある結果がある', (): IdentifiedResult => ({
      fullName: 'features/order-cancel.feature#注文を取り消すと、在庫を戻す',
      ...(testCaseId !== undefined && { testCaseId }),
      labels: [{ name: 'tag', value: '@scenario-order-cancel-001' }],
      parameters: [],
    }))
    const identity = whenStepSync('結果の ID を計算する', () => scenarioIdentity(item))
    thenStepSync('識別子の無い結果の履歴のキーと一致する', () => {
      expect(identity?.historyId).toBe(key)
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
