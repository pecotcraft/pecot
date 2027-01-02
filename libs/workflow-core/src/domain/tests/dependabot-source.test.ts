/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import type { DependabotResult, DependabotSource } from '../dependabot-source.js'

testFeature('PA-ACTION-TRACKER_SYNC')

// 取得元の契約: 結果は kind で判別でき、失敗の kind は失敗の情報（network は message）を持つ。
// 実体（GitHub）は infra、利用側（判定）は domain/dependabot.ts が持つ。ここはメモリ上の実装で形を固定する。
function memorySource(results: {
  readonly alerts: DependabotResult<readonly string[]>
  readonly enabled: DependabotResult<boolean>
}): DependabotSource {
  return {
    listOpenAlerts: () => Promise.resolve(results.alerts),
    isAlertsEnabled: () => Promise.resolve(results.enabled),
  }
}

describe('DependabotSource', () => {
  it('取得に成功した場合は、結果が kind と value を持つ', async () => {
    await explains('Dependabot の alert の取得元（`DependabotSource`）が返す、成功の結果のテストです。alert の一覧と有効かどうかのどちらも、`kind` が `ok` で、`value` に取得した値を持つことを確認します。')
    const source = givenStepSync('alert の一覧と有効かどうかのどちらも成功する取得元がある', () => memorySource({ alerts: { kind: 'ok', value: ['a', 'b'] }, enabled: { kind: 'ok', value: true } }))
    const results = await whenStep('alert の一覧と有効かどうかを取得する', async () => ({
      alerts: await source.listOpenAlerts('o', 'r'),
      enabled: await source.isAlertsEnabled('o', 'r'),
    }))
    thenStepSync('どちらも kind が ok で、取得した値を持つ', () => {
      expect(results).toEqual({ alerts: { kind: 'ok', value: ['a', 'b'] }, enabled: { kind: 'ok', value: true } })
    })
  })

  it('取得に失敗した場合は、forbidden・failure が failure を、network が message を持つ', async () => {
    await explains('Dependabot の alert の取得元（`DependabotSource`）が返す、失敗の結果のテストです。`forbidden`・`failure` は失敗の情報を、`network` は `message` を持ち、渡した結果がそのまま返ることを確認します。')
    const kinds = givenStepSync('失敗の 3 種類の結果がある', (): readonly DependabotResult<boolean>[] => {
      const failure = { message: 'x', statusCode: 403, responseBody: undefined }
      return [
        { kind: 'forbidden', failure },
        { kind: 'failure', failure },
        { kind: 'network', message: 'timeout' },
      ]
    })
    const results = await whenStep('失敗の結果ごとに、有効かどうかを取得元から取得する', async () => {
      const fetched: DependabotResult<boolean>[] = []
      for (const result of kinds) {
        const source = memorySource({ alerts: { kind: 'network', message: 'n' }, enabled: result })
        fetched.push(await source.isAlertsEnabled('o', 'r'))
      }
      return fetched
    })
    thenStepSync('渡した結果がそのまま返り、失敗の種類が順に並ぶ', () => {
      expect(results.map((result, index) => result === kinds.at(index))).toEqual([true, true, true])
      expect(results.map(result => result.kind)).toEqual(['forbidden', 'failure', 'network'])
    })
  })
})
