import { describe, expect, it } from 'vitest'

import { SSO_TOOL_NAMES } from '../../../../tests/_helpers/sso-tool-names.js'
import { ALLOWLIST } from '../../../domain/allowlist.js'
import { allTools } from '../index.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

describe('allTools', () => {
  it('SSO の 2 件に続けて、許可リストの 22 件を同じ並びで公開する', async () => {
    await explains('公開するツールの一覧を返す `allTools` のテストです。ツールが 24 件で、ツール名が SSO の 2 件、許可リストのツール名の順に並ぶことを確認します。')
    const expectedNames = givenStepSync('SSO の 2 件のツール名と許可リストのツール名がある', () => [
      ...SSO_TOOL_NAMES,
      ...ALLOWLIST.map(entry => entry.toolName),
    ])
    const tools = whenStepSync('allTools を呼び出す', () => allTools())

    thenStepSync('ツールが 24 件で、ツール名が SSO の 2 件、許可リストのツール名の順に並ぶ', () => {
      // 並びの元は「SSO 2 件 + 許可リスト」。定義書との突き合わせは
      // src/mcp/tests/contract.test.ts が持つ。
      expect(tools).toHaveLength(24)
      expect(tools.map(tool => tool.name)).toEqual(expectedNames)
    })
  })

  it('引数を省略しても、既定値でツールの一覧を作成できる', async () => {
    await explains('公開するツールの一覧を返す `allTools` のテストです。引数を省略した場合と空のオブジェクトを渡した場合で、ツール名の並びが同じであることを確認します。')
    const list = givenStepSync('引数を取れる allTools がある', () => allTools)
    const [omitted, empty] = whenStepSync('引数を省略した場合と空のオブジェクトを渡した場合で allTools を呼び出す', () => [list(), list({})])

    thenStepSync('ツール名の並びが一致する', () => {
      // serve.ts は allTools() を引数なしで呼ぶ。
      expect(omitted.map(tool => tool.name)).toEqual(empty.map(tool => tool.name))
    })
  })
})
