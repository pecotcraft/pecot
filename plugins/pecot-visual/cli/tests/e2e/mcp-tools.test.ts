// CUJ: MCP クライアントが `node dist/main.js` へ stdio 接続し、次のツールを呼ぶ。
// drawio_export（chromium 取得済みのみ）。slide_convert は数分かかるため含めない。

/* eslint-disable security/detect-non-literal-fs-filename */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Client は mutable なクラス型 */
import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import type { Client } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { attachFile, attachOutput } from '../_helpers/attach.js'
import { AttachingClient } from '../_helpers/attaching-client.js'
import { isBrowserReady } from '../_helpers/browser-ready.js'
import { CLI_DIST, CLI_ROOT, drainStderr, makeTransport } from '../_helpers/mcp-stdio.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, step, thenStepSync, whenStep } from '../_helpers/step.js'

/**
SDK の request timeout。既定の 60s だと hang したときに it の timeout まで待たされる。
*/
const REQUEST_TIMEOUT_MS = 15_000

const isChromiumReady = await isBrowserReady()

/**
drawio_export は embed.diagrams.net の往復と chromium 2 回の起動を含むため、他のツールより長く待つ。
it の timeout はこれに 30s 足し、子プロセス stderr 付きで落ちる callTool の timeout を先に発火させる。
*/
const DRAWIO_EXPORT_TIMEOUT_MS = 90_000

// 警告 0 件で URL を返す既存 fixture。out_path を省略するので、PNG 生成とネットワークのどちらにも触れない。
const MINIMAL_DRAWIO = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'minimal.drawio')
// drawio_export の icons_dir。プラグイン同梱のカタログを渡す (chromium 未取得のケースではガードが先に返るため中身は使われない)。
const ICONS_DIR = path.join(CLI_ROOT, '..', 'assets', 'drawio-icons')

/**
接続済みクライアントを渡して 1 本のシナリオを動かせ、後片付けまで面倒を見る。
*/
async function withClient(
  scenario: (client: Client, readStderr: () => string) => Promise<void>,
  environmentOverrides: Readonly<Record<string, string>> = {},
): Promise<void> {
  const transport = makeTransport(environmentOverrides)
  const readStderr = drainStderr(transport.stderr)
  const client = new AttachingClient({ name: 'pecotv-e2e-tools', version: '0.0.0' })
  try {
    await step('MCP のサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))
    await scenario(client, readStderr)
  }
  finally {
    await client.close()
    // 子の stderr は判定の失敗メッセージにだけ使うが、落ちた理由の手掛かりなので残す。
    const stderr = readStderr()
    if (stderr !== '') attachOutput('MCP サーバ', undefined, '', stderr)
  }
}

// 引数を Record で受けるのは、client.callTool の戻り型が、structuredContent を持たない応答型との union だから。
// これは src/mcp/tests 側と同じ扱い。
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function dataOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return structuredOf(result)
}

const workDirectory = useTemporaryDirectory('pecotv-test-e2e-', { hook: 'all' })

beforeAll(() => {
  if (!existsSync(CLI_DIST)) {
    throw new Error(`cli dist が存在しません: ${CLI_DIST}\n先に \`pnpm build\` を実行してください`)
  }
})

afterAll(() => {
  if (workDirectory() !== '') rmSync(workDirectory(), { recursive: true, force: true })
})

describe('MCP のツール (stdio)', () => {
  it.skipIf(!isChromiumReady)('`drawio_export` を `out_path` つきで呼ぶと、SVG と同じ名前の PDF のパスを返す', async () => {
    await explains('`drawio_export` ツールのテストです。実際の Chromium で `out_path` を指定して呼んだ場合に、SVG と兄弟の PDF を書き出し、結果に両方のパスと `pdfFailed: false` を含めることを確認します。')
    const outPath = workDirectory('export-ok', 'diagram.drawio.svg')
    const pdfPath = workDirectory('export-ok', 'diagram.drawio.pdf')

    await withClient(async (client, readStderr) => {
      const input = givenStepSync('callTool に渡す入力がある', () => [{ name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR, out_path: outPath } }, { timeout: DRAWIO_EXPORT_TIMEOUT_MS }] satisfies Parameters<typeof client.callTool>)
      const called = await whenStep('実 Chromium で drawio_export を呼ぶ', async () => await client.callTool(...input))
      await attachFile('書き出した SVG', outPath)
      await attachFile('書き出した PDF', pdfPath)

      thenStepSync('エラーなく drawio.export.done を返し、SVG と PDF のパスが出力先と一致して pdfFailed が false になる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(called)).toMatchObject({
          event: 'drawio.export.done',
          file: outPath,
          pdf: pdfPath,
          pdfFailed: false,
        })
      })
      thenStepSync('SVG が書き出され、PDF は %PDF- で始まる', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(readFileSync(pdfPath).subarray(0, 5).toString('latin1')).toBe('%PDF-')
      })
    })
  }, DRAWIO_EXPORT_TIMEOUT_MS + 30_000)

  it.skipIf(!isChromiumReady)('`drawio_export` は PDF の生成に失敗しても、SVG を返して警告を添える', async () => {
    await explains('`drawio_export` ツールの PDF の生成に失敗した場合のテストです。PDF の生成を強制的に失敗させた場合に、エラーにはせず、SVG を書き出し、`pdfFailed: true` と警告 1 件を返すことを確認します。')
    const outPath = workDirectory('export-degrade', 'diagram.drawio.svg')
    const pdfPath = workDirectory('export-degrade', 'diagram.drawio.pdf')

    await withClient(async (client, readStderr) => {
      const input = givenStepSync('callTool に渡す入力がある', () => [{ name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR, out_path: outPath } }, { timeout: DRAWIO_EXPORT_TIMEOUT_MS }] satisfies Parameters<typeof client.callTool>)
      const called = await whenStep('PDF の生成を失敗させて drawio_export を呼ぶ', async () => await client.callTool(...input))
      await attachFile('書き出した SVG', outPath)

      thenStepSync('エラーにならず pdfFailed と警告が返った', () => {
        // 警告ありでも SVG は書けているので isError を立てない。
        // 失敗の理由（SVG export の時間切れ等）は ToolResult の本文に出るため、子プロセスの stderr と並べて残す。
        expect(called.isError, `ToolResult: ${JSON.stringify(called).slice(0, 2000)}\n子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(structuredOf(called)).not.toHaveProperty('kind')
        expect(dataOf(called)).toMatchObject({
          event: 'drawio.export.done',
          file: outPath,
          // eslint-disable-next-line unicorn/no-null -- JSON の契約が `pdf: null`
          pdf: null,
          pdfFailed: true,
          warnings: [expect.stringContaining('PDF export failed')],
        })
        expect(structuredOf(called)).not.toHaveProperty('stderr')
      })
      thenStepSync('SVG だけが残った', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(existsSync(pdfPath)).toBe(false)
      })
    }, { PECOTV_FORCE_PDF_FAIL: '1' })
  }, DRAWIO_EXPORT_TIMEOUT_MS + 30_000)
})
