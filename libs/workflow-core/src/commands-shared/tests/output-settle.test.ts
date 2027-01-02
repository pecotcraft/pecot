/**
@module-tag component
*/
import { describe, expect, it, vi } from 'vitest'

import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { createOutput, settle } from '../output.js'

testFeature('PW-MCP-COMMON')

function capture(isDryRun: boolean): string {
  const chunks: string[] = []
  const stderr = (text: string): void => {
    chunks.push(text)
  }
  settle(createOutput(isDryRun, { stdout: vi.fn(), stderr }), { verb: 'skip', target: 'step' })
  return chunks.join('')
}

describe('settle', () => {
  it('dry-run の場合は、実行予定の行だけを標準エラー出力に表示する', async () => {
    await explains('処理の結果を表示する `settle` のテストです。dry-run の場合に、`dry-run: would skip step` の 1 行だけを標準エラー出力に表示することを確認します。')
    const isDryRun = givenStepSync('dry-run の指定がある', () => true)
    const output = whenStepSync('結果を表示して、標準エラー出力の内容を集める', () => capture(isDryRun))
    thenStepSync('実行予定の 1 行だけを表示する', () => {
      expect(output).toBe('dry-run: would skip step\n')
    })
  })

  it('実行する場合は、結果の行だけを標準エラー出力に表示する', async () => {
    await explains('処理の結果を表示する `settle` のテストです。dry-run でない通常の実行の場合に、`skipped: step` の 1 行だけを標準エラー出力に表示することを確認します。')
    const isDryRun = givenStepSync('dry-run の指定が無い', () => false)
    const output = whenStepSync('結果を表示して、標準エラー出力の内容を集める', () => capture(isDryRun))
    thenStepSync('結果の 1 行だけを表示する', () => {
      expect(output).toBe('skipped: step\n')
    })
  })
})
