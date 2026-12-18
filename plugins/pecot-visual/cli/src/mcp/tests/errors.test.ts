// ネガティブなテストケースの応答形のテスト。inputSchema 違反と未捕捉例外は structuredContent を伴わず、相対パス (invalid-path) と実行失敗は kind つきで返す。
// サーバ稼働継続は、エラーの後に正常呼び出しが通ることで見る。

import path from 'node:path'

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { z } from 'zod'

import { allTools } from '../tools/index.js'
import type { ToolDefinition } from '../server.js'
import { isRecord } from '../../../tests/_helpers/records.js'
import { verifies } from '../../../tests/_helpers/verifies.js'
import { closeMcp, connectMcp, type ConnectedMcp } from './_client.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'

// src/mcp/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
// 警告 0 件で URL を返す既存 fixture。out_path を省略するので、PNG 生成とネットワークのどちらにも触れない。
const MINIMAL_DRAWIO = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'minimal.drawio')
const MISSING_DRAWIO = path.join(PLUGIN_ROOT, 'no-such-dir-980', 'missing.drawio')

// 引数を Record で受けるのは、client.callTool の戻り型が CallToolResult と互換応答型の union だから。
// 片側に content / structuredContent が無い。どちらも文字列キーの index signature は持つ。
function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function firstTextOf(result: Readonly<Record<string, unknown>>): string {
  const content = result['content']
  if (!Array.isArray(content)) throw new TypeError('content が配列ではありません')
  const block: unknown = content[0]
  if (!isRecord(block) || typeof block['text'] !== 'string') throw new Error('text ブロックが返っていません')
  return block['text']
}

describe('MCP ツールのネガティブなテストケースの応答', () => {
  let connected: ConnectedMcp | undefined

  beforeAll(async () => {
    connected = await connectMcp(allTools())
  })

  afterAll(async () => {
    if (connected !== undefined) await closeMcp(connected)
  })

  function client(): ConnectedMcp['client'] {
    if (connected === undefined) throw new Error('サーバへ接続できていません')
    return connected.client
  }

  it('必須パラメータを指定しない場合は、入力の検証で失敗し、structuredContent を返さない', async (context) => {
    await verifies(context, 'PV-COMMON-01')
    await explains('必須パラメーターを指定せずに `drawio_create` を呼び出した場合のテストです。入力の検証でエラーになり、`structuredContent` を返さず、`Input validation error:` を含むメッセージを返すことを確認します。')
    const mcp = await givenStep('MCP サーバへ接続している', () => client())
    const called = await whenStep('必須パラメータ無しで drawio_create を呼ぶ', async () => await mcp.callTool({ name: 'drawio_create', arguments: {} }))

    thenStepSync('入力の検証エラーになり、structuredContent が無い', () => {
      expect(called.isError).toBe(true)
      expect(called.structuredContent).toBeUndefined()
      expect(firstTextOf(called)).toContain('Input validation error:')
    })
  })

  it('パラメータの型が一致しない場合も、入力の検証で失敗する', async () => {
    await explains('真偽値のパラメーター `png` に文字列を指定した場合のテストです。必須パラメーターを指定しない場合と同じく、入力の検証でエラーになり、`structuredContent` を返さないことを確認します。')
    const mcp = await givenStep('MCP サーバへ接続している', () => client())
    const called = await whenStep('png に文字列を渡して drawio_create を呼ぶ', async () => await mcp.callTool({
      name: 'drawio_create',
      arguments: { input_path: MINIMAL_DRAWIO, png: 'yes' },
    }))

    thenStepSync('入力の検証エラーになり、structuredContent が無い', () => {
      expect(called.isError).toBe(true)
      expect(called.structuredContent).toBeUndefined()
      expect(firstTextOf(called)).toContain('Input validation error:')
    })
  })

  it('相対パスを指定すると、実際の処理を呼び出さずに、invalid-path で失敗する', async () => {
    await explains('存在しない相対パスを `input_path` に指定した場合のテストです。実際の処理には進まず、`input-not-found` ではなく `invalid-path` を返し、絶対パスが必要であることを伝えることを確認します。')
    // 存在しない相対パスを渡す。実処理まで進んでいれば「入力不在」の input-not-found になるため、
    // invalid-path が返ること自体、「実行前に弾いた」証拠になる。
    const mcp = await givenStep('MCP サーバへ接続している', () => client())
    const called = await whenStep('存在しない相対パスで drawio_create を呼ぶ', async () => await mcp.callTool({
      name: 'drawio_create',
      arguments: { input_path: 'no-such-dir-980/missing.drawio' },
    }))

    thenStepSync('invalid-path の失敗になり、絶対パスを求める案内を返す', () => {
      const structured = structuredOf(called)
      expect(called.isError).toBe(true)
      expect(structured['kind']).toBe('invalid-path')
      expect(firstTextOf(called)).toContain('must be an absolute path')
    })
  })

  it('入力ファイルが存在しない場合は、実行の失敗として input-not-found を返す', async () => {
    await explains('存在しない絶対パスを `input_path` に指定した場合のテストです。`kind` が `input-not-found` のエラーになり、メッセージが `detail` と同じ内容になることを確認します。')
    const mcp = await givenStep('MCP サーバへ接続している', () => client())
    const called = await whenStep('存在しない絶対パスで drawio_create を呼ぶ', async () => await mcp.callTool({
      name: 'drawio_create',
      arguments: { input_path: MISSING_DRAWIO },
    }))

    thenStepSync('input-not-found の失敗になり、メッセージが detail と同じ内容になる', () => {
      const structured = structuredOf(called)
      expect(called.isError).toBe(true)
      expect(structured['kind']).toBe('input-not-found')
      expect(structured).not.toHaveProperty('reason')
      expect(firstTextOf(called)).toBe(structured['detail'])
    })
  })

  it('エラーが 2 回続いた後でも、同じ接続で正常な呼び出しが成功する', async (context) => {
    await verifies(context, 'PV-COMMON-12')
    await explains('入力の検証エラーと実行の失敗を 1 回ずつ起こした後のテストです。同じ接続で、正常な `drawio_create` の呼び出しが成功し、URL が返ることを確認します。')
    // 入力検証エラー (キューに載る前で弾かれる) と実行エラー (キューを通る) を 1 件ずつ挟み、
    // どちらのルートもサーバとキューを壊さないことを見る。
    const mcp = await givenStep('MCP サーバへ接続している', () => client())
    const invalid = await whenStep('入力の検証エラーになる呼び出しをする', async () => await mcp.callTool({ name: 'drawio_create', arguments: {} }))
    const failed = await whenStep('実行の失敗になる呼び出しをする', async () => await mcp.callTool({ name: 'drawio_create', arguments: { input_path: MISSING_DRAWIO } }))
    const succeeded = await whenStep('エラーの後に正常な入力で呼ぶ', async () => await mcp.callTool({ name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO } }))

    thenStepSync('2 回はエラーになり、その後の呼び出しが URL を返す', () => {
      const structured = structuredOf(succeeded)
      expect(invalid.isError).toBe(true)
      expect(failed.isError).toBe(true)
      expect(succeeded.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
      expect(structured['url'])
        .toEqual(expect.stringContaining('https://'))
    })
  })

  it('ハンドラ内で捕捉されない例外が発生しても、その呼び出しだけが失敗し、サーバーは呼び出しを受け付け続ける', async (context) => {
    await verifies(context, 'PV-COMMON-14')
    await explains('ハンドラが例外を発生させるテスト用のツールを登録した場合のテストです。そのツールの呼び出しだけがエラーになり、続けて呼び出した別のツールは正常に応答することを確認します。')
    // 実ツールのハンドラは例外を捕捉して ok:false を返す設計なので、未捕捉例外のルートは
    // 意図的に throw するツールを登録して直接作る。
    const exploding: ToolDefinition = {
      name: 'exploding',
      config: { title: 'Test tool', description: '未捕捉例外の検証用', inputSchema: z.object({}) },
      handler: () => {
        throw new Error('意図的な失敗')
      },
    }
    const survivor: ToolDefinition = {
      name: 'survivor',
      config: { title: 'Test tool', description: '後続呼び出しの検証用', inputSchema: z.object({}) },
      handler: () => Promise.resolve({ content: [{ type: 'text', text: 'alive' }] }),
    }

    const local = await givenStep('例外を発生させるツールと正常なツールを登録した MCP サーバへ接続している', async () => await connectMcp([exploding, survivor]))
    try {
      const exploded = await whenStep('例外を発生させるツールを呼ぶ', async () => await local.client.callTool({ name: 'exploding', arguments: {} }))
      const alive = await whenStep('続けて別のツールを呼ぶ', async () => await local.client.callTool({ name: 'survivor', arguments: {} }))

      thenStepSync('例外のツールだけがエラーになり、別のツールが応答する', () => {
        expect(exploded.isError).toBe(true)
        expect(firstTextOf(exploded)).toContain('意図的な失敗')
        expect(alive.isError).toBeUndefined()
        expect(alive.content).toEqual([{ type: 'text', text: 'alive' }])
      })
    }
    finally {
      await closeMcp(local)
    }
  })
})
