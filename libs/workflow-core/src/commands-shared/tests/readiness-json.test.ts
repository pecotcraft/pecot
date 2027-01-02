/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { createIssueReference } from '../../domain/reference-parser.js'
import { createRepositoryReference } from '../../domain/repository-resolver.js'
import { readinessJson } from '../readiness-json.js'

testFeature('PW-MCP-ISSUE_JUDGE')

const DEMO = createRepositoryReference('acme', 'demo')

describe('readinessJson', () => {
  it('スタック先と理由のコードが存在しない場合は、null として JSON に出力する', async () => {
    await explains('判定を JSON の形に変換する関数（`readinessJson`）のテストです。スタック先が存在しない場合は `null`、存在する場合は番号・リポジトリ・ブランチの形になり、理由のコードは `null` になることを確認します。')
    const stackOn = givenStepSync('番号 2 の Issue とブランチ feat/2 のスタック先がある', () => ({ issue: createIssueReference(DEMO, 2), branch: 'feat/2' }))
    const json = whenStepSync('スタック先の無い判定と、スタック先のある判定を JSON の形に変換する', () => [
      readinessJson({ kind: 'startable', stackOn: undefined, reason: undefined, needsReview: false, attention: [] }, '着手できる'),
      readinessJson({ kind: 'stackable', stackOn, reason: undefined, needsReview: false, attention: [] }, 'スタック'),
    ])
    thenStepSync('スタック先が無い場合は null、ある場合は番号・リポジトリ・ブランチの形になり、理由のコードは null になる', () => {
      expect(json).toEqual([
        // eslint-disable-next-line unicorn/no-null -- JSON の出力の null
        { kind: 'startable', stackOn: null, reason: null, text: '着手できる' },
        // eslint-disable-next-line unicorn/no-null -- JSON の出力の null
        { kind: 'stackable', stackOn: { number: 2, repository: 'acme/demo', branch: 'feat/2' }, reason: null, text: 'スタック' },
      ])
    })
  })
})
