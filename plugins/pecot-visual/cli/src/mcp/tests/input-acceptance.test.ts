// 入力の受理・拒否の特性テスト (#1228)。MCP SDK の入力検証層を全ツールで通し、受理・拒否する入力とハンドラへ届く値が SDK の版に依らず同じであることを pin する。
// 本番の createMcpServer に handler だけを spy に差し替え、serveStdio で 2025 系と 2026-07-28 系のクライアントから回す。

import type { CallToolResult } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { isRecord } from '../../../tests/_helpers/records.js'
import { rejectionOf } from '../../../tests/_helpers/rejection.js'
import { verifies } from '../../../tests/_helpers/verifies.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { toCallToolResult } from '../result.js'
import { allTools } from '../tools/index.js'
import {
  classifyCall,
  closeMcp,
  connectMcp,
  connectSpied,
  INVALID_PARAMS_CODE,
  negotiatedVersionOf,
  PROTOCOL_ERAS,
  spyDataOf,
  spyCallResultOf,
  type ProtocolEra,
  type SpiedMcp,
} from './_client.js'
import { explains } from '../../../tests/_helpers/explains.js'

type Arguments = Readonly<Record<string, unknown>>

interface ToolTable {
  readonly tool: string
  /**
  必須パラメータだけの入力。
  */
  readonly minimal: Arguments
  /**
  minimal を受理したとき、ハンドラへ届く値 (既定値の適用後)。
  */
  readonly delivered: Arguments
  /**
  全パラメータを指定した入力。既定値と異なる値を使い、そのままハンドラへ届くことを見る。
  */
  readonly full: Arguments
  /**
  スキーマ違反の入力。ラベルは拒否の理由。
  */
  readonly rejects: readonly (readonly [label: string, arguments_: Arguments])[]
}

const TABLES: readonly ToolTable[] = [
  {
    tool: 'slide_create',
    minimal: { project_dir: '/work/deck', theme: 'file:/work/theme' },
    delivered: { project_dir: '/work/deck', theme: 'file:/work/theme', force: false },
    full: { project_dir: '/work/deck', theme: 'git+https://example.com/org/theme.git#v1.0.0', force: true },
    rejects: [
      ['必須の project_dir が無い', { theme: 'file:/work/theme' }],
      ['必須の theme が無い', { project_dir: '/work/deck' }],
      ['project_dir が数値', { project_dir: 1, theme: 'file:/work/theme' }],
      ['theme が数値', { project_dir: '/work/deck', theme: 1 }],
      ['force が文字列', { project_dir: '/work/deck', theme: 'file:/work/theme', force: 'true' }],
    ],
  },
  {
    tool: 'slide_convert',
    minimal: { project_dir: '/work/deck' },
    delivered: { project_dir: '/work/deck', cache: true },
    full: {
      project_dir: '/work/deck',
      out_path: '/work/out.pptx',
      theme: '@scope/theme',
      spacing_json_path: '/work/spacing.json',
      href_json_path: '/work/href.json',
      transition_type: 'morph',
      transition_duration_ms: 800,
      morph_option: 'byWord',
      cache: false,
    },
    rejects: [
      ['必須の project_dir が無い', {}],
      ['project_dir が数値', { project_dir: 1 }],
      ['transition_type が enum 外', { project_dir: '/work/deck', transition_type: 'slide' }],
      ['morph_option が enum 外', { project_dir: '/work/deck', morph_option: 'byLine' }],
      ['transition_duration_ms が 0', { project_dir: '/work/deck', transition_duration_ms: 0 }],
      ['transition_duration_ms が小数', { project_dir: '/work/deck', transition_duration_ms: 1.5 }],
      ['transition_duration_ms が文字列', { project_dir: '/work/deck', transition_duration_ms: '500' }],
      ['cache が文字列', { project_dir: '/work/deck', cache: 'false' }],
    ],
  },
  {
    tool: 'slide_sync',
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck', node_modules_only: false },
    full: { dir: '/work/deck', theme: 'file:/work/theme', node_modules_only: true },
    rejects: [
      ['必須の dir が無い', {}],
      ['dir が配列', { dir: ['/work/deck'] }],
      ['theme が数値', { dir: '/work/deck', theme: 1 }],
      ['node_modules_only が数値', { dir: '/work/deck', node_modules_only: 1 }],
    ],
  },
  {
    tool: 'slide_lint',
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck' },
    full: { dir: '/work/deck' },
    rejects: [
      ['必須の dir が無い', {}],
      ['dir が数値', { dir: 1 }],
    ],
  },
  {
    tool: 'slide_dev',
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck', stop: false },
    full: { dir: '/work/deck', port: 3031, stop: true },
    rejects: [
      ['必須の dir が無い', {}],
      ['port が 0', { dir: '/work/deck', port: 0 }],
      ['port が 65536', { dir: '/work/deck', port: 65_536 }],
      ['port が小数', { dir: '/work/deck', port: 3030.5 }],
      ['port が文字列', { dir: '/work/deck', port: '3030' }],
      ['stop が文字列', { dir: '/work/deck', stop: 'true' }],
    ],
  },
  {
    tool: 'slide_page',
    minimal: { layout: 'cover', dir: '/work/deck', file: 'intro' },
    delivered: { layout: 'cover', dir: '/work/deck', file: 'intro', force: false },
    full: { layout: 'cover', dir: '/work/deck', file: 'intro.md', force: true },
    rejects: [
      ['必須の layout が無い', { dir: '/work/deck', file: 'intro' }],
      ['必須の dir が無い', { layout: 'cover', file: 'intro' }],
      ['必須の file が無い', { layout: 'cover', dir: '/work/deck' }],
      ['layout が数値', { layout: 1, dir: '/work/deck', file: 'intro' }],
      ['force が文字列', { layout: 'cover', dir: '/work/deck', file: 'intro', force: 'true' }],
    ],
  },
  {
    tool: 'slide_theme',
    minimal: { dir: '/work/deck' },
    delivered: { dir: '/work/deck' },
    full: { dir: '/work/deck' },
    rejects: [
      ['必須の dir が無い', {}],
      ['dir が数値', { dir: 1 }],
    ],
  },
  {
    tool: 'drawio_create',
    minimal: { input_path: '/work/a.drawio' },
    delivered: { input_path: '/work/a.drawio', mode: 'view', png: true },
    full: { input_path: '/work/a.drawio', mode: 'edit', out_path: '/work/a.html', theme: 'file:/work/theme', png: false },
    rejects: [
      ['必須の input_path が無い', {}],
      ['mode が enum 外', { input_path: '/work/a.drawio', mode: 'preview' }],
      ['png が文字列', { input_path: '/work/a.drawio', png: 'true' }],
      ['theme が数値', { input_path: '/work/a.drawio', theme: 1 }],
      ['out_path が数値', { input_path: '/work/a.drawio', out_path: 1 }],
    ],
  },
  {
    tool: 'drawio_export',
    minimal: { input_path: '/work/a.drawio' },
    delivered: { input_path: '/work/a.drawio', print_hash: false, pdf: true },
    full: { input_path: '/work/a.drawio', icons_dir: '/work/icons', out_path: '/work/a.svg', print_hash: true, pdf: false },
    rejects: [
      ['必須の input_path が無い', {}],
      ['input_path が数値', { input_path: 1 }],
      ['print_hash が文字列', { input_path: '/work/a.drawio', print_hash: 'true' }],
      ['pdf が数値', { input_path: '/work/a.drawio', pdf: 0 }],
    ],
  },
  {
    tool: 'evidence_create',
    minimal: { input_path: '/work/spec.json' },
    delivered: { input_path: '/work/spec.json' },
    full: { input_path: '/work/spec.json', out_path: '/work/evidence.xlsx' },
    rejects: [
      ['必須の input_path が無い', {}],
      ['input_path が数値', { input_path: 1 }],
      ['out_path が真偽値', { input_path: '/work/spec.json', out_path: true }],
    ],
  },
  {
    tool: 'runtime_setup',
    minimal: {},
    delivered: {},
    full: {},
    rejects: [],
  },
  {
    tool: 'file_lint',
    minimal: { file_path: '/work/deck/pages/intro.md' },
    delivered: { file_path: '/work/deck/pages/intro.md' },
    full: { file_path: '/work/deck/pages/intro.md', cwd: '/work/deck' },
    rejects: [
      ['必須の file_path が無い', {}],
      ['file_path が数値', { file_path: 1 }],
      ['cwd が真偽値', { file_path: '/work/deck/pages/intro.md', cwd: true }],
    ],
  },
  {
    tool: 'file_validate',
    minimal: { file_path: '/work/deck/pages/intro.md' },
    delivered: { file_path: '/work/deck/pages/intro.md' },
    full: { file_path: '/work/deck/pages/intro.md', cwd: '/work/deck' },
    rejects: [
      ['必須の file_path が無い', {}],
      ['file_path が数値', { file_path: 1 }],
      ['cwd が真偽値', { file_path: '/work/deck/pages/intro.md', cwd: true }],
    ],
  },
  {
    tool: 'file_brief',
    minimal: { file_path: '/work/deck/pages/intro.md' },
    delivered: { file_path: '/work/deck/pages/intro.md' },
    full: { file_path: '/work/deck/pages/intro.md', cwd: '/work/deck' },
    rejects: [
      ['必須の file_path が無い', {}],
      ['file_path が数値', { file_path: 1 }],
      ['cwd が真偽値', { file_path: '/work/deck/pages/intro.md', cwd: true }],
    ],
  },
]

const UNEXPECTED = { unexpected_property: 'x' }

/**
slide_lint の handler だけを差し替えたサーバへ接続し、tools/call の結果を返す。
*/
async function callLintWith(era: ProtocolEra, handlerResult: () => CallToolResult): Promise<CallToolResult> {
  const lint = allTools().find(tool => tool.name === 'slide_lint')
  if (lint === undefined) throw new Error('slide_lint が公開されていません')
  const connected = await connectMcp([{ ...lint, handler: () => Promise.resolve(handlerResult()) }], { era })
  try {
    return await connected.client.callTool({ name: 'slide_lint', arguments: { dir: '/work/deck' } })
  }
  finally {
    await closeMcp(connected)
  }
}

describe.each(PROTOCOL_ERAS)('MCP ツールの入力の受理・拒否 (クライアントのプロトコル世代: %s)', (era: ProtocolEra) => {
  let mcp: SpiedMcp

  beforeAll(async () => {
    mcp = await connectSpied(era)
  })

  afterAll(async () => {
    await closeMcp(mcp)
  })

  it('クライアントは、指定したプロトコル世代の版で接続する', async () => {
    await explains('クライアントのプロトコル世代ごとの接続のテストです。ネゴシエーションの結果が、その世代に対応するプロトコル版と一致することを確認します。')
    givenStepSync('クライアントが MCP サーバへ接続している', () => mcp)
    const negotiated = whenStepSync('ネゴシエーションされたプロトコル版を読む', () => mcp.client.getNegotiatedProtocolVersion())

    thenStepSync('世代に対応するプロトコル版と一致する', () => {
      expect(negotiated).toBe(negotiatedVersionOf(era))
    })
  })

  it('テストの表は、公開されているすべてのツールを同じ順序で含む', async () => {
    await explains('入力の受理と拒否を検証する表のテストです。表に含まれるツール名が、公開されているすべてのツールと同じ順序で一致することを確認します。')
    givenStepSync('入力の検証の表と公開しているツールの定義がある', () => TABLES)
    const [tableTools, exposedTools] = whenStepSync('表のツール名と公開しているツール名を並べる', () => [TABLES.map(table => table.tool), allTools().map(tool => tool.name)])

    thenStepSync('ツール名の並びが一致する', () => {
      expect(tableTools).toEqual(exposedTools)
    })
  })

  describe.each(TABLES)('$tool', (table) => {
    it('必須だけの入力を受理し、既定値を補ってハンドラへ渡す', async () => {
      await explains(`必須パラメーターだけを指定して、\`${table.tool}\` を呼び出した場合のテストです。入力が受理され、省略したパラメーターに既定値が補われた状態でハンドラに渡されることを確認します。`)
      const before = givenStepSync('MCP サーバへ接続していて、記録済みの呼び出しの件数を控えてある', () => mcp.calls.length)
      const outcome = await whenStep('必須パラメーターだけで呼ぶ', async () => classifyCall(mcp.client, table.tool, table.minimal))

      thenStepSync('受理され、既定値が補われた引数がハンドラへ届く', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([{ name: table.tool, arguments: table.delivered }])
      })
    })

    it('全パラメータの入力を受理し、そのままハンドラへ渡す', async () => {
      await explains(`すべてのパラメーターを指定して、\`${table.tool}\` を呼び出した場合のテストです。入力が受理され、指定した値がそのままハンドラに渡されることを確認します。`)
      const before = givenStepSync('MCP サーバへ接続していて、記録済みの呼び出しの件数を控えてある', () => mcp.calls.length)
      const outcome = await whenStep('全パラメーターを指定して呼ぶ', async () => classifyCall(mcp.client, table.tool, table.full))

      thenStepSync('受理され、指定した引数がそのままハンドラへ届く', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([{ name: table.tool, arguments: table.full }])
      })
    })

    it('宣言していないキーは、拒否せずに受理し、ハンドラへは渡さない', async (context) => {
      await verifies(context, 'PV-COMMON-02')
      await explains(`宣言していないキーを加えて、\`${table.tool}\` を呼び出した場合のテストです。入力が受理され、宣言していないキーが取り除かれた状態でハンドラに渡されることを確認します。`)
      const before = givenStepSync('MCP サーバへ接続していて、記録済みの呼び出しの件数を控えてある', () => mcp.calls.length)
      const outcome = await whenStep('宣言していないキーを加えて呼ぶ', async () => classifyCall(mcp.client, table.tool, { ...table.minimal, ...UNEXPECTED }))

      thenStepSync('受理され、宣言外のキーが除かれた引数がハンドラへ届く', () => {
        expect(outcome).toBe('accepted')
        expect(mcp.calls.slice(before)).toEqual([{ name: table.tool, arguments: table.delivered }])
      })
    })

    it('成功の結果は、outputSchema の検証を通り、クライアントへ届く', async () => {
      await explains(`\`${table.tool}\` が成功の結果を返した場合のテストです。出力スキーマの検証を通過し、エラーにはならず、\`structuredContent\` がクライアントへ届くことを確認します。`)
      givenStepSync('MCP サーバへ接続していて、ツールが成功の結果を返す', () => mcp)
      const called = await whenStep('必須パラメーターだけで呼び、成功の結果を受け取る', async () => mcp.client.callTool({ name: table.tool, arguments: { ...table.minimal } }))

      thenStepSync('isError が無く、structuredContent がクライアントへ届く', () => {
        expect(called.isError).toBeUndefined()
        expect(called.structuredContent).toEqual(spyCallResultOf(table.tool).structuredContent)
      })
    })

    it.for(table.rejects)('スキーマ違反を拒否する: %s', async ([label, arguments_], context) => {
      await verifies(context, 'PV-COMMON-01')
      await explains(`スキーマに違反する入力（${label}）で、\`${table.tool}\` を呼び出した場合のテストです。入力がスキーマの検証で拒否され、ハンドラに届かないことを確認します。`)
      const before = givenStepSync('MCP サーバへ接続していて、記録済みの呼び出しの件数を控えてある', () => mcp.calls.length)
      const outcome = await whenStep('スキーマに違反する引数で呼ぶ', async () => classifyCall(mcp.client, table.tool, arguments_))

      thenStepSync('スキーマで拒否され、ハンドラへ届かない', () => {
        expect(outcome).toBe('schema-rejected')
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })

  describe('結果の outputSchema 検証', () => {
    it('失敗の結果（isError と structuredContent）は、スキーマの検証による拒否とは区別され、クライアントへ届く', async () => {
      await explains('ハンドラが失敗の結果（`isError` と `structuredContent`）を返した場合のテストです。スキーマの検証による拒否にはならず、失敗の内容がそのままクライアントに届くことを確認します。')
      const failure = givenStepSync('失敗の結果を作ってある', () => toCallToolResult({ ok: false, kind: 'unknown', detail: 'failed', data: { event: 'x' } }))
      const called = await whenStep('失敗の結果を返すハンドラで slide_lint を呼ぶ', async () => callLintWith(era, () => failure))

      thenStepSync('isError が立ち、structuredContent がそのままクライアントへ届く', () => {
        expect(called.isError).toBe(true)
        expect(called.structuredContent).toEqual(failure.structuredContent)
      })
    })

    it('outputSchema に違反する structuredContent は拒否され、違反した値はクライアントへ届かない', async () => {
      await explains('ハンドラが、出力スキーマに違反する `structuredContent` を返した場合のテストです。エラーになり、`structuredContent` はクライアントに届かず、`Output validation error` を含むメッセージを返すことを確認します。')
      const violating: CallToolResult = givenStepSync('出力スキーマに違反する結果を作ってある', () => ({ content: [{ type: 'text', text: '{}' }], structuredContent: { kind: 1 } }))
      const called = await whenStep('違反する結果を返すハンドラで slide_lint を呼ぶ', async () => callLintWith(era, () => violating))

      thenStepSync('エラーになり、出力の検証エラーのメッセージが返る', () => {
        expect(called.isError).toBe(true)
        expect(called.structuredContent).toBeUndefined()
        const [block] = called.content
        expect(block?.type === 'text' ? block.text : '').toContain('Output validation error')
      })
    })

    it('宣言していない項目を含む成功の結果は拒否され、その項目はクライアントへ届かない', async () => {
      await explains('成功の結果に、出力スキーマで宣言していない項目が含まれる場合のテストです。エラーになり、`structuredContent` はクライアントに届かず、`Output validation error` を含むメッセージを返すことを確認します。')
      const undeclared = givenStepSync('宣言していない項目を加えた成功の結果を作ってある', () => toCallToolResult({ ok: true, data: { ...spyDataOf('slide_lint'), undeclared: 1 }, message: 'lint' }))
      const called = await whenStep('宣言外の項目を返すハンドラで slide_lint を呼ぶ', async () => callLintWith(era, () => undeclared))

      thenStepSync('エラーになり、出力の検証エラーのメッセージが返る', () => {
        expect(called.isError).toBe(true)
        expect(called.structuredContent).toBeUndefined()
        const [block] = called.content
        expect(block?.type === 'text' ? block.text : '').toContain('Output validation error')
      })
    })

    it('必須の項目が不足している成功の結果は拒否され、クライアントへ届かない', async () => {
      await explains('成功の結果から、出力スキーマで必須の項目（`outcome`）を取り除いた場合のテストです。エラーになり、`structuredContent` はクライアントに届かず、`Output validation error` を含むメッセージを返すことを確認します。')
      const missing = givenStepSync('outcome を除いた成功の結果を作ってある', () => {
        const { outcome: _dropped, ...withoutOutcome } = spyDataOf('slide_lint')
        return toCallToolResult({ ok: true, data: withoutOutcome, message: 'lint' })
      })
      const called = await whenStep('必須の項目が無い結果を返すハンドラで slide_lint を呼ぶ', async () => callLintWith(era, () => missing))

      thenStepSync('エラーになり、出力の検証エラーのメッセージが返る', () => {
        expect(called.isError).toBe(true)
        expect(called.structuredContent).toBeUndefined()
        const [block] = called.content
        expect(block?.type === 'text' ? block.text : '').toContain('Output validation error')
      })
    })
  })

  describe('未知ツール', () => {
    it('存在しないツールは、JSON-RPC エラー（-32602）で拒否し、ハンドラへ届かない', async (context) => {
      await verifies(context, 'PV-COMMON-13')
      await explains('存在しないツール名で呼び出した場合のテストです。JSON-RPC のエラーコード `-32602` で拒否され、ハンドラに届かないことを確認します。')
      const before = givenStepSync('MCP サーバへ接続していて、記録済みの呼び出しの件数を控えてある', () => mcp.calls.length)
      const error: unknown = await whenStep('存在しないツール名で呼ぶ', async () => rejectionOf(mcp.client.callTool({ name: 'no_such_tool', arguments: {} })))

      thenStepSync('エラーコード -32602 で拒否され、ハンドラへ届かない', () => {
        expect(isRecord(error) && error['code']).toBe(INVALID_PARAMS_CODE)
        expect(mcp.calls).toHaveLength(before)
      })
    })
  })
})
