/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'
import { exportEntries } from '../bin/export-interface.js'
import { makeTemporaryDirectory, writeTree } from '../../../libs/workflow-core/tests/_helpers/temporary.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const ACTION = `name: pecot board sync
description: Move board items by the readiness of their Issues
inputs:
  token:
    description: GitHub token
    required: true
  dry-run:
    description: Print the plan without writing
    default: 'false'
outputs:
  moved:
    description: Number of moved items
runs:
  using: node24
  main: dist/index.mjs
`

describe('export-interface', () => {
  it('action.yml の inputs と outputs から、action の面を持つ項目を作る', async () => {
    await explains('定義書の項目を作る `exportEntries` のテストです。`action.yml` を 1 つ置いた場合に、`inputs` を入力のスキーマに、`outputs` を action の出力に写した項目を作ることを確認します。')
    const root = await givenStep('action.yml と無関係のワークフローを持つ一時のディレクトリがある', () => {
      const directory = makeTemporaryDirectory('pecot-export-')
      writeTree(directory, { 'board-sync/action.yml': ACTION, 'workflows/x.yml': 'x: 1\n' })
      return directory
    })
    const entries = await whenStep('exportEntries を呼び出す', () => exportEntries(root))
    await thenStep('inputs と outputs を写した 1 件の項目を返す', () => {
      expect(entries).toEqual([{
        id: 'PA-BOARD-SYNC',
        name: 'board sync',
        description: 'Move board items by the readiness of their Issues',
        surfaces: { action: { path: 'packages/pecot-actions/board-sync' } },
        hidden: false,
        deprecated: false,
        input: {
          type: 'object',
          properties: {
            'dry-run': { type: 'string', default: 'false', description: 'Print the plan without writing' },
            'token': { type: 'string', description: 'GitHub token' },
          },
          required: ['token'],
          additionalProperties: false,
        },
        action: { outputs: { moved: 'Number of moved items' } },
      }])
    })
  })
})
