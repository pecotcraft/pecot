/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'

import { outcomeOf, replay } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { isToolFile, sortToolModules, toolModuleOf } from '../tool-module.js'

testFeature('PW-MCP-COMMON')

function toolNamed(name: string): ToolDefinition {
  return defineTool({
    name,
    title: 'Test tool',
    description: 'テスト用のツール',
    input: z.strictObject({}),
    output: z.strictObject({}),
    run: () => Promise.resolve<0>(0),
  })
}

describe('sortToolModules', () => {
  it('ツールを番号の小さい順に並べ、番号が同じツールは名前の順に並べる', async () => {
    await explains('公開するツールを並べ替える `sortToolModules` のテストです。番号が異なるツールは数値の小さい順に並び、番号が同じ 2 つのツールは名前の順に並ぶことを確認します。')
    const modules = givenStepSync('番号が 100・20・20・3 のツールがある', () => [
      { order: 100, tool: toolNamed('workflow_doctor') },
      { order: 20, tool: toolNamed('pr_wait') },
      { order: 20, tool: toolNamed('pr_check') },
      { order: 3, tool: toolNamed('session_show') },
    ])
    const names = whenStepSync('ツールを並べ替える', () => sortToolModules(modules).map(item => item.tool.name))
    thenStepSync('番号の小さい順、番号が同じなら名前の順に並ぶ', () => {
      expect(names).toEqual(['session_show', 'pr_check', 'pr_wait', 'workflow_doctor'])
    })
  })
})

describe('isToolFile', () => {
  it('ツール名の語彙の組み合わせになる .ts と .js だけを、ツールのファイルとして選ぶ', async () => {
    await explains('ツールのファイルを選ぶ `isToolFile` のテストです。型定義・ソースマップ・共通の処理のファイル・`tests` のディレクトリを選ばないことを確認します。')
    const files = givenStepSync('ツールのファイルと、ほかのファイルの名前がある', () => [
      'pr-check.ts', 'pr-attachment-render.js', 'pr-check.d.ts', 'pr-check.js.map', 'pr-attachment-ops.ts', 'workflow-target.ts', 'registry.ts', 'tests',
    ])
    const selected = whenStepSync('ツールのファイルを選ぶ', () => files.filter(file => isToolFile(file)))
    thenStepSync('ツールの .ts と .js だけが残る', () => {
      expect(selected).toEqual(['pr-check.ts', 'pr-attachment-render.js'])
    })
  })
})

describe('toolModuleOf', () => {
  it('ファイルが order と tool を export していると、その 2 つを返す', async () => {
    await explains('読み込んだファイルからツールを取り出す `toolModuleOf` のテストです。ファイル名とツール名が対応する場合に、export した `order` と `tool` をそのまま返すことを確認します。')
    const tool = givenStepSync('pr_check のツールがある', () => toolNamed('pr_check'))
    const result = whenStepSync('pr-check.ts の export から取り出す', () => toolModuleOf('pr-check.ts', { order: 10, tool }))
    thenStepSync('同じ番号とツールを返す', () => {
      expect(result).toEqual({ order: 10, tool })
    })
  })

  it.for([
    { reason: 'order と tool が無い', loaded: {}, missing: 'order, tool' },
    { reason: 'order が無い', loaded: { tool: toolNamed('pr_check') }, missing: 'order' },
    { reason: 'tool が無い', loaded: { order: 10 }, missing: 'tool' },
    { reason: 'tool がツールの定義でない', loaded: { order: 10, tool: { name: 'pr_check' } }, missing: 'tool' },
  ])('$reason ファイルは、ファイル名と不足している export を示すエラーにする', async ({ loaded, missing }) => {
    await explains('読み込んだファイルからツールを取り出す `toolModuleOf` のテストです。必要な export が不足している場合に、ファイル名と不足している export をエラーの文で示すことを確認します。')
    const file = givenStepSync('必要な export が不足しているファイルがある', () => 'pr-check.ts')
    const outcome = whenStepSync('ツールを取り出す', () => outcomeOf(() => toolModuleOf(file, loaded)))
    thenStepSync('ファイル名と、不足している export を示すエラーになる', () => {
      expect(() => replay(outcome)).toThrow(new TypeError(`pr-check.ts does not export ${missing}`))
    })
  })

  it('ファイル名がツール名と対応しないと、正しいファイル名を示すエラーにする', async () => {
    await explains('読み込んだファイルからツールを取り出す `toolModuleOf` のテストです。`pr-wait.ts` が `pr_check` を定義している場合に、変更後のファイル名をエラーの文で示すことを確認します。')
    const tool = givenStepSync('pr_check のツールがある', () => toolNamed('pr_check'))
    const outcome = whenStepSync('pr-wait.ts の export から取り出す', () => outcomeOf(() => toolModuleOf('pr-wait.ts', { order: 10, tool })))
    thenStepSync('変更後のファイル名を示すエラーになる', () => {
      expect(() => replay(outcome)).toThrow('pr-wait.ts defines pr_check. Rename the file to pr-check.ts')
    })
  })
})
