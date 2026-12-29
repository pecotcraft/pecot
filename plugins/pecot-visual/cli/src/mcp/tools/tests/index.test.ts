// ツールの一覧の組み立てのコンポーネント統合テスト。公開する全ツールは src/mcp/tests/contract.test.ts が見る。

import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'
import { slideTools } from '../index.js'

describe('slideTools', () => {
  it('4 件を既定 deps で組み立てる', async () => {
    await explains('`slideTools` が返すツールの一覧のテストです。既定の依存で組み立てた場合に、`slide_create`・`slide_convert`・`slide_sync`・`slide_lint` の順に 4 件のツールを返すことを確認します。')
    const build = givenStepSync('ツールを組み立てる slideTools がある', () => slideTools)
    const tools = whenStepSync('既定の依存で slideTools を呼ぶ', () => build())

    thenStepSync('ツール名が slide_create・slide_convert・slide_sync・slide_lint の順に並ぶ', () => {
      expect(tools.map(tool => tool.name))
        .toEqual(['slide_create', 'slide_convert', 'slide_sync', 'slide_lint'])
    })
  })
})
