// サーバの起動ファイル（src/main.ts）と、package.json の bin の形。実プロセスでの起動は tests/e2e/mcp-stdio.test.ts が見る。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { step, stepSync } from '../../../tests/_helpers/step.js'
import { isRecord } from '../../../tests/_helpers/records.js'
import { suggestedNodeVersion } from '../../node-runtime.js'
import { mcpServeDefaultDependencies } from '../serve.js'
import { allTools } from '../tools/index.js'
import type * as MainModule from '../../main.js'

const CLI_ROOT = path.resolve(import.meta.dirname, '../../..')

function readPackageJson(): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path.join(CLI_ROOT, 'package.json'), 'utf8'))
  if (!isRecord(parsed)) throw new TypeError('package.json がオブジェクトではありません')
  return parsed
}

describe('サーバの起動ファイル', () => {
  it('package.json の bin は pecot-visual-mcp だけで dist/main.js を指す', async () => {
    await explains('`package.json` の `bin` のテストです。`bin` が `pecot-visual-mcp` だけで、`dist/main.js` を指していることを確認します。')
    const bin = stepSync('package.json の bin を読む', () => readPackageJson()['bin'])
    stepSync('bin が pecot-visual-mcp だけで dist/main.js を指すことを比べる', () => {
      expect(bin).toStrictEqual({ 'pecot-visual-mcp': 'dist/main.js' })
    })
  })

  it('CLI の起動ファイルを持たず commander に依存しない', async () => {
    await explains('CLI の廃止後の構成のテストです。`dist/cli.js` と `src/cli.ts` が存在せず、`dependencies` に `commander` が含まれないことを確認します。')
    const state = stepSync('CLI の起動ファイルと commander への依存を調べる', () => {
      const dependencies = readPackageJson()['dependencies']
      return {
        hasDistCli: existsSync(path.join(CLI_ROOT, 'dist/cli.js')),
        hasCommander: isRecord(dependencies) && Object.hasOwn(dependencies, 'commander'),
        hasSourceCli: existsSync(path.join(CLI_ROOT, 'src/cli.ts')),
      }
    })
    stepSync('起動ファイルが無く commander が dependencies に無いことを比べる', () => {
      expect(state.hasDistCli).toBe(false)
      expect(state.hasCommander).toBe(false)
      expect(state.hasSourceCli).toBe(false)
    })
  })

  it('既定の依存で作るサーバの tools/list が allTools の名前と一致する', async () => {
    await explains('MCP サーバーの `tools/list` のテストです。既定の依存で作成したサーバーへ接続した場合に、返るツールの名前が `allTools` の名前と一致することを確認します。')
    const names = await step('既定の依存のサーバへつないで tools/list を呼ぶ', async () => {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const handle = serveStdio(mcpServeDefaultDependencies().createServer, { transport: serverTransport })
      const client = new Client({ name: 'entry-test', version: '0.0.0' })
      try {
        await client.connect(clientTransport)
        const listed = await client.listTools()
        return listed.tools.map(tool => tool.name)
      }
      finally {
        await client.close()
        await handle.close()
      }
    })
    stepSync('ツール名が allTools の名前と一致することを比べる', () => {
      expect(names).toEqual(allTools().map(tool => tool.name))
    })
  })
})

describe('main', () => {
  const loaded = { count: 0 }
  const executeMcpServe = vi.fn()

  // 本物の serve.js は実 stdin/stdout へ繋ぐ。読み込まれたかと、渡した依存だけを見る。
  function mockServe(): void {
    vi.doMock('../serve.js', () => {
      loaded.count += 1
      return { executeMcpServe, mcpServeDefaultDependencies }
    })
  }

  async function importMain(): Promise<typeof MainModule> {
    vi.resetModules()
    mockServe()
    return import('../../main.js')
  }

  afterEach(() => {
    vi.doUnmock('../serve.js')
    vi.restoreAllMocks()
    executeMcpServe.mockReset()
    loaded.count = 0
    process.exitCode = 0
  })

  it('修正版未満の Node.js では SDK を読み込まずに案内を stderr に出し exitCode 1 で終える', async () => {
    await explains('`main` の Node.js の版の lint のテストです。修正版未満の Node.js の場合に、SDK を読み込まず、案内を標準エラー出力に表示して、終了コード 1 で終了することを確認します。')
    const writes: string[] = []
    const isStdoutSpy = stepSync('stderr に書かれた文字列を集め、stdout への書き込みは捨てる', () => {
      vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        writes.push(String(chunk))
        return true
      })
      return vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
    })
    const { main } = await step('serve.js を差し替えて main を読み込む', async () => await importMain())

    await step('Node.js 24.20.0 として main を動かす', async () => {
      await main('24.20.0')
    })

    stepSync('終了コードと stderr の案内と、サーバが起動しないことを比べる', () => {
      expect(process.exitCode).toBe(1)
      expect(writes.join('')).toContain('error: Node.js 24.20.0 does not include fixes for known vulnerabilities')
      expect(isStdoutSpy).not.toHaveBeenCalled()
      expect(loaded.count).toBe(0)
      expect(executeMcpServe).not.toHaveBeenCalled()
    })
  })

  it('修正版未満の Node.js では案内の 2 行目以降が空白 2 つで始まる', async () => {
    await explains('`main` の Node.js の版の lint のテストです。修正版未満の Node.js の場合に、案内の 2 行目以降が空白 2 つで始まることを確認します。')
    const writes: string[] = []
    stepSync('stderr に書かれた文字列を集める', () => {
      vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
        writes.push(String(chunk))
        return true
      })
    })
    const { main } = await step('serve.js を差し替えて main を読み込む', async () => await importMain())

    await step('Node.js 24.20.0 として main を動かす', async () => {
      await main('24.20.0')
    })

    stepSync('2 行目以降が空白 2 つで始まることを比べる', () => {
      const lines = writes.join('').trimEnd().split('\n')
      expect(lines.length).toBeGreaterThanOrEqual(3)
      for (const line of lines.slice(1)) expect(line).toMatch(/^ {2}\S/)
    })
  })

  it('許可される Node.js では引数に関わらず既定の依存でサーバを起動する', async () => {
    await explains('`main` のサーバー起動のテストです。許可される Node.js の場合に、引数に関わらず既定の依存でサーバーを 1 回だけ起動し、終了コードを書き換えないことを確認します。')
    const { main } = await step('serve.js を差し替えて main を読み込む', async () => await importMain())
    const previousArgv = process.argv
    try {
      await step('引数 mcp と非 0 の終了コードを仕込んで main を動かす', async () => {
        process.argv = ['node', 'main.js', 'mcp']
        // 非 0 を仕込み、main() が exitCode を書き換えないことを見る。
        process.exitCode = 9
        await main(suggestedNodeVersion())
      })

      stepSync('サーバが 1 回だけ既定の依存で起動し、終了コードが変わらないことを比べる', () => {
        expect(loaded.count).toBe(1)
        expect(executeMcpServe).toHaveBeenCalledExactlyOnceWith(mcpServeDefaultDependencies)
        expect(process.exitCode).toBe(9)
      })
    }
    finally {
      process.argv = previousArgv
    }
  })
})
