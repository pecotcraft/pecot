/**
@module-tag component
*/
import { describe, expect, it, vi } from 'vitest'

import { outcomeOf, replay } from '../../../../../../../tools/living-docs/src/vitest/outcome.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'
import type { ToolDefinition } from '../../server.js'
import { isToolFile, sortToolModules, toolModuleOf, type ToolModule } from '../_tool-module.js'

testFeature('PT-MCP-COMMON')

function toolModule(name: string, order: number): ToolModule {
  return {
    name,
    order,
    create: (): ToolDefinition => {
      throw new Error('このテストでは定義を作成しない')
    },
  }
}

describe('sortToolModules', () => {
  it('ツールを番号の小さい順に並べ、番号が同じツールは名前の順に並べる', async () => {
    await explains('公開するツールを並べ替える `sortToolModules` のテストです。番号が異なるツールは数値の小さい順に並び、番号が同じ 2 つのツールは名前の順に並ぶことを確認します。')
    const modules = givenStepSync('番号が 100・20・20・3 のツールがある', () => [
      toolModule('aws_a', 100),
      toolModule('aws_c', 20),
      toolModule('aws_b', 20),
      toolModule('aws_d', 3),
    ])
    const names = whenStepSync('ツールを並べ替える', () => sortToolModules(modules).map(item => item.name))
    thenStepSync('番号の小さい順、番号が同じなら名前の順に並ぶ', () => {
      expect(names).toEqual(['aws_d', 'aws_b', 'aws_c', 'aws_a'])
    })
  })
})

describe('isToolFile', () => {
  it('aws- で始まる .ts と .js だけを、ツールのファイルとして選ぶ', async () => {
    await explains('ツールのファイルを選ぶ `isToolFile` のテストです。型定義・ソースマップ・共通のファイル・`tests` のディレクトリを選ばないことを確認します。')
    const files = givenStepSync('ツールのファイルと、ほかのファイルの名前がある', () => [
      'aws-s3-ls.ts', 'aws-s3-ls.js', 'aws-s3-ls.d.ts', 'aws-s3-ls.js.map', 'aws-s3-ls.d.ts.map', '_shared.ts', 'index.ts', 'tests',
    ])
    const selected = whenStepSync('ツールのファイルを選ぶ', () => files.filter(file => isToolFile(file)))
    thenStepSync('ツールの .ts と .js だけが残る', () => {
      expect(selected).toEqual(['aws-s3-ls.ts', 'aws-s3-ls.js'])
    })
  })
})

describe('toolModuleOf', () => {
  it('ファイルが tool を正しい形で export していると、その tool を返す', async () => {
    await explains('読み込んだファイルからツールを取り出す `toolModuleOf` のテストです。ファイル名とツール名が対応する場合に、export した `tool` をそのまま返すことを確認します。')
    const tool = givenStepSync('aws_s3_ls のツールがある', () => toolModule('aws_s3_ls', 10))
    const result = whenStepSync('aws-s3-ls.ts の export から取り出す', () => toolModuleOf('aws-s3-ls.ts', { tool }))
    thenStepSync('同じツールを返す', () => {
      expect(result).toBe(tool)
    })
  })

  it.for([
    { reason: 'tool の export が無い', loaded: {}, missing: 'tool' },
    { reason: 'tool に order が無い', loaded: { tool: { name: 'aws_s3_ls', create: vi.fn() } }, missing: 'tool.order' },
    { reason: 'tool に name が無い', loaded: { tool: { order: 10, create: vi.fn() } }, missing: 'tool.name' },
    { reason: 'tool の create が関数でない', loaded: { tool: { name: 'aws_s3_ls', order: 10, create: 'x' } }, missing: 'tool.create' },
  ])('$reason ファイルは、ファイル名と不足している $missing を示すエラーにする', async ({ loaded, missing }) => {
    await explains('読み込んだファイルからツールを取り出す `toolModuleOf` のテストです。必要な export が不足している場合に、ファイル名と不足している export をエラーの文で示すことを確認します。')
    const file = givenStepSync('必要な export が不足しているファイルがある', () => 'aws-s3-ls.ts')
    const outcome = whenStepSync('ツールを取り出す', () => outcomeOf(() => toolModuleOf(file, loaded)))
    thenStepSync('ファイル名と、不足している export を示すエラーになる', () => {
      expect(() => replay(outcome)).toThrow(`aws-s3-ls.ts does not export ${missing}`)
    })
  })

  it('ファイル名がツール名と対応しないと、正しいファイル名を示すエラーにする', async () => {
    await explains('読み込んだファイルからツールを取り出す `toolModuleOf` のテストです。`aws-s3.ts` が `aws_s3_ls` を定義している場合に、変更後のファイル名をエラーの文で示すことを確認します。')
    const tool = givenStepSync('aws_s3_ls のツールがある', () => toolModule('aws_s3_ls', 10))
    const outcome = whenStepSync('aws-s3.ts の export から取り出す', () => outcomeOf(() => toolModuleOf('aws-s3.ts', { tool })))
    thenStepSync('変更後のファイル名を示すエラーになる', () => {
      expect(() => replay(outcome)).toThrow('aws-s3.ts defines aws_s3_ls. Rename the file to aws-s3-ls.ts')
    })
  })
})
