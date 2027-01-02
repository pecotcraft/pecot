/**
@module-tag component
*/
// 全ツールの入力の受理・拒否を、SDK の検証層を通して固定する特性テスト。
// 本番の createMcpServer に、handler だけを spy へ差し替えた実ツールの定義を渡す。拒否した入力は spy に届かない。

import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { compareStrings } from '../../../tests/_helpers/compare-strings.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { loadCases } from '../../../tests/_helpers/load-cases.js'
import { SSO_TOOL_NAMES } from '../../../tests/_helpers/sso-tool-names.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync, givenStep } from '../../../tests/_helpers/step.js'
import { toCallToolResult } from '../result.js'
import { allTools } from '../tools/index.js'
import {
  classifyCall,
  closeMcp,
  connectMcp,
  connectSpied,
  negotiatedVersionOf,
  PROTOCOL_ERAS,
  spyResultOf,
  type ProtocolEra,
  type SpiedMcp,
} from './_client.js'
import type { InputCase } from './input-cases/_input-case.js'

testFeature('PT-MCP-COMMON')

/**
input-cases/ のツールごとのファイルにある入力の表。
*/
const INPUT_CASES = await loadCases<InputCase>(path.join(import.meta.dirname, 'input-cases'))

/**
SSO の 2 件は region を持たない (profile のみ)。
*/
const SSO_NAMES: ReadonlySet<string> = new Set(SSO_TOOL_NAMES)

const STRICT_ELEMENT_CASES = INPUT_CASES
  .filter(({ strictElement }) => strictElement !== undefined)
  .map(({ name, strictElement = {} }) => ({ tool: name, args: strictElement }))

function sortedNames(tools: readonly Readonly<{ name: string }>[]): readonly string[] {
  return tools.map(tool => tool.name).toSorted(compareStrings)
}

describe.each(PROTOCOL_ERAS)('input-acceptance (全ツールの入力の受理・拒否) [%s]', (era: ProtocolEra) => {
  let mcp: SpiedMcp

  beforeAll(async () => {
    mcp = await connectSpied(era)
  })

  afterAll(async () => {
    await closeMcp(mcp)
  })

  it('クライアントは、期待したプロトコルの版で接続する', async () => {
    await explains('MCP のクライアントとサーバの接続のテストです。接続した場合に、ネゴシエーションしたプロトコルの版が、テストの対象の版と一致することを確認します。')
    const client = givenStepSync('MCP のサーバにつないである', () => mcp.client)
    const negotiated = whenStepSync('ネゴシエーションしたプロトコルの版を取り出す', () => client.getNegotiatedProtocolVersion())

    thenStepSync('ネゴシエーションした版が、テストの対象の版と一致する', () => {
      expect(negotiated).toBe(negotiatedVersionOf(era))
    })
  })

  it('テストの表のツール名は、公開しているツールの全件と、過不足なく一致する', async () => {
    await explains('このテストの入力の表のテストです。表のツール名の集合が、サーバが公開するツールの名前の集合と一致することを確認します。')
    const caseNames = givenStepSync('テストの入力の表がある', () => sortedNames(INPUT_CASES))
    const published = whenStepSync('公開しているツール名を集める', () => sortedNames(allTools()))

    thenStepSync('表のツール名が、公開しているツール名と過不足なく一致する', () => {
      expect(caseNames).toEqual(published)
    })
  })

  describe.each(INPUT_CASES)('$name', (toolCase) => {
    it('必須の入力だけを渡すと受け付け、既定値を補って handler へ渡す', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。必須の入力だけを渡した場合に、入力を受け付け、既定値を補った引数が handler に 1 回だけ渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('必須の入力だけでツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, toolCase.minimal))

      thenStepSync('入力を受け付け、既定値を補った引数が handler に 1 回だけ渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([
          { name: toolCase.name, arguments: toolCase.minimalReceived ?? toolCase.minimal },
        ])
      })
    })

    it('すべてのパラメータを指定した入力を受け付け、そのまま handler へ渡す', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。すべてのパラメータを既定値以外の値で指定した場合に、入力を受け付け、指定した値のまま handler に 1 回だけ渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('すべてのパラメータを指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, toolCase.full))

      thenStepSync('入力を受け付け、指定した値のまま handler に 1 回だけ渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([{ name: toolCase.name, arguments: toolCase.full }])
      })
    })

    it('最上位に宣言していないプロパティを渡すと、受け付けたうえで取り除き、handler へ渡さない', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。最小の入力に `unexpected_key` を加えた場合に、入力を受け付け、そのキーを取り除いた引数だけが handler に渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('宣言していないプロパティを加えてツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, unexpected_key: 'x' }))

      thenStepSync('入力を受け付け、宣言していないプロパティを取り除いた引数だけが handler に渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([
          { name: toolCase.name, arguments: toolCase.minimalReceived ?? toolCase.minimal },
        ])
      })
    })

    it.each(toolCase.required)('必須の入力 %s が指定されていないと、拒否する', async (missing) => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。必須のパラメータを 1 つ欠いた入力を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const rest = Object.fromEntries(Object.entries(toolCase.minimal).filter(([key]) => key !== missing))
      const outcome = await whenStep('必須のパラメータを 1 つ欠いてツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, rest))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })

    it.each(Object.entries(toolCase.invalid))('%s の入力を、スキーマの検証で拒否する', async (_label, override) => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。型の不一致、`enum` の範囲外、数値の範囲外などの不正な値を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('不正な値を指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, ...override }))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })

    it('profile の書式に合わない値を渡すと、拒否する', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。`profile` に `bad profile!` を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('書式に合わない profile を指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, profile: 'bad profile!' }))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe.each(INPUT_CASES.filter(item => !SSO_NAMES.has(item.name)))('$name の region', (toolCase) => {
    it('region の書式に合わない値を渡すと、拒否する', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。`region` に `Tokyo` を渡した場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('書式に合わない region を指定してツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, region: 'Tokyo' }))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe.each(INPUT_CASES.filter(item => SSO_NAMES.has(item.name)))('$name の region', (toolCase) => {
    it('SSO のツールに region を渡すと、受け付けたうえで取り除き、handler へ渡さない', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。SSO のツールは `region` を宣言していないため、`region` を渡した場合に、入力を受け付け、`region` を取り除いた引数だけが handler に渡されることを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('region を指定して SSO のツールを呼び出す', async () => classifyCall(mcp.client, toolCase.name, { ...toolCase.minimal, region: 'Tokyo' }))

      thenStepSync('入力を受け付け、region を取り除いた引数だけが handler に渡される', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([
          { name: toolCase.name, arguments: toolCase.minimalReceived ?? toolCase.minimal },
        ])
      })
    })
  })

  describe('strictObject 要素の宣言外キー', () => {
    it.for(STRICT_ELEMENT_CASES)('ツール $tool は、配列の要素に宣言していないキーがある入力を拒否する', async ({ tool, args }) => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。配列の要素のオブジェクトに `extra` のような宣言していないキーを含めた場合に、スキーマの検証で拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('宣言していないキーを含む要素でツールを呼び出す', async () => classifyCall(mcp.client, tool, args))

      thenStepSync('スキーマの検証で拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe('未知ツール', () => {
    it('存在しないツール名を呼び出すと、スキーマの拒否とは別の形で拒否し、handler へ渡さない', async () => {
      await explains('MCP の入力検証（SDK の検証層）が、ツールの入力を受け付けるか拒否するかのテストです。存在しない `aws_nothing_here` を呼び出した場合に、未知のツールとして拒否され、handler が呼ばれないことを確認します。')
      const before = givenStepSync('MCP のサーバにつないであり、handler の呼び出しを記録している', () => mcp.calls.length)
      const outcome = await whenStep('存在しないツール名を呼び出す', async () => classifyCall(mcp.client, 'aws_nothing_here', {}))

      thenStepSync('未知のツールとして拒否され、handler が呼ばれない', () => {
        expect(outcome).toBe('unknown-tool')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe('結果の outputSchema 検証', () => {
    it('成功の結果は、出力スキーマの検証を通ってクライアントへ届く', async () => {
      await explains('結果の出力スキーマの検証のテストです。`aws_sts_get_caller_identity` を呼び出した場合に、`isError` が未設定で、`structuredContent` が handler の結果と一致することを確認します。')
      const client = givenStepSync('MCP のサーバにつないであり、handler が成功の結果を返す', () => mcp.client)
      const called = await whenStep('MCP で aws_sts_get_caller_identity を呼び出す', async () => {
        return client.callTool({ name: 'aws_sts_get_caller_identity', arguments: {} })
      })

      thenStepSync('isError が未設定で、structuredContent が handler の結果と一致する', () => {
        expect(called.isError).toBeUndefined()
        expect(called.structuredContent).toEqual(toCallToolResult(spyResultOf('aws_sts_get_caller_identity')).structuredContent)
      })
    })

    it.for(INPUT_CASES)('ツール $name の成功の結果に宣言していない項目があると、Output validation error で拒否する', async ({ name, minimal }) => {
      await explains('結果の出力スキーマの検証のテストです。宣言していない項目を含む成功の結果を handler が返した場合は、`isError` が真で、内容に `Output validation error` を含むことを確認します。')
      const tool = allTools().find(item => item.name === name)
      if (tool === undefined) throw new Error(`${name} が公開されていません`)
      const extra = toCallToolResult({ ok: true, data: { undeclared: 1 }, message: 'extra' })
      const violating = await givenStep('宣言していない項目を返す handler の MCP のサーバにつないである', async () => {
        return connectMcp([{ ...tool, handler: () => Promise.resolve(extra) }], { era })
      })
      try {
        const called = await whenStep('MCP でツールを呼び出す', async () => violating.client.callTool({ name, arguments: { ...minimal } }))

        thenStepSync('isError が真で、内容に Output validation error を含む', () => {
          expect(called.isError).toBe(true)
          expect(JSON.stringify(called.content)).toContain('Output validation error')
        })
      }
      finally {
        await closeMcp(violating)
      }
    })

    it('失敗の結果も、出力スキーマの検証を通ってクライアントへ届く', async () => {
      await explains('結果の出力スキーマの検証のテストです。`kind` と `detail` を持つ失敗の結果を handler が返した場合に、`isError` が真で、`structuredContent` が handler の結果と一致することを確認します。')
      const failure = toCallToolResult({
        ok: false,
        kind: 'permission-denied',
        detail: '権限が不足しています',
        data: { log: 'AccessDenied' },
      })
      const sts = allTools().find(tool => tool.name === 'aws_sts_get_caller_identity')
      if (sts === undefined) throw new Error('aws_sts_get_caller_identity が公開されていません')
      const failing = await givenStep('失敗の結果を返す handler の MCP のサーバにつないである', async () => {
        return connectMcp([{ ...sts, handler: () => Promise.resolve(failure) }], { era })
      })
      try {
        const called = await whenStep('MCP で aws_sts_get_caller_identity を呼び出す', async () => failing.client.callTool({ name: sts.name, arguments: {} }))

        thenStepSync('isError が真で、structuredContent が handler の結果と一致する', () => {
          expect(called.isError).toBe(true)
          expect(called.structuredContent).toEqual(failure.structuredContent)
        })
      }
      finally {
        await closeMcp(failing)
      }
    })

    it('出力スキーマに違反する structuredContent は、拒否する', async () => {
      await explains('結果の出力スキーマの検証のテストです。型が合わない `log` を含む結果を handler が返した場合は、`isError` が真になり、内容に `Output validation error` を含むことを確認します。')
      const sts = allTools().find(tool => tool.name === 'aws_sts_get_caller_identity')
      if (sts === undefined) throw new Error('aws_sts_get_caller_identity が公開されていません')
      const violating = await givenStep('出力スキーマに違反する結果を返す handler の MCP のサーバにつないである', async () => {
        return connectMcp([{
          ...sts,
          handler: () => Promise.resolve({ content: [], structuredContent: { log: 1 } }),
        }], { era })
      })
      try {
        const called = await whenStep('MCP で aws_sts_get_caller_identity を呼び出す', async () => violating.client.callTool({ name: sts.name, arguments: {} }))

        thenStepSync('isError が真で、内容に Output validation error を含む', () => {
          expect(called.isError).toBe(true)
          expect(JSON.stringify(called.content)).toContain('Output validation error')
        })
      }
      finally {
        await closeMcp(violating)
      }
    })
  })
})
