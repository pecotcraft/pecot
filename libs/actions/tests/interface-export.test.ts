import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'
import { exportEntries, main } from '../bin/export-interface.js'
import { makeTemporaryDirectory, writeTree } from '../../workflow-core/tests/_helpers/temporary.js'

interface Captured {
  readonly io: { readonly stdout: (text: string) => void, readonly stderr: (text: string) => void }
  readonly errors: string[]
}

function capture(): Captured {
  const errors: string[] = []
  const io = {
    stdout: (): void => undefined,
    stderr: (text: string): void => {
      errors.push(text)
    },
  }
  return { io, errors }
}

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
        surfaces: { action: { path: 'actions/board-sync' } },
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

  it('引数が --check・--write でないと、使い方を出して 2 を返す', async () => {
    await explains('`bin/export-interface.ts` の `main` のテストです。引数を渡さない場合に、標準エラーに使い方を出して 2 を返すことを確認します。')
    const result = await givenStep('出力を集める入出力がある', () => capture())
    const code = await whenStep('引数なしで main を呼び出す', () => main([], result.io))
    await thenStep('使い方を標準エラーに出して 2 を返す', () => {
      expect(code).toBe(2)
      expect(result.errors.join('')).toContain('usage')
    })
  })
})
