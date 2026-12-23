// drawio_export の兄弟 PDF に関する応答形のコンポーネント統合テスト。drawio.test.ts は module を mock しない前提のため、embed export を差し替える本テストは分ける。
// Chromium の取得済み判定は引数確認との順序を観測するため差し替え可能にしてある（標準は取得済み）。

/* eslint-disable security/detect-non-literal-fs-filename -- mkdtemp で作った一時ディレクトリ配下のみ */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as ChromiumModule from '../../../infra/playwright/chromium.js'
import type { ToolCallContext } from '../../server.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { drawioExportTool as drawioExportDefinition } from '../drawio.js'
import { withOutputCheck } from './_output.js'

const drawioExportTool = withOutputCheck(drawioExportDefinition)

const EMBED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" style="color-scheme: light dark;" width="201px" height="121px"><g/></svg>'
const PDF_BYTES = Buffer.from('%PDF-1.4 stub')

const chromiumState = vi.hoisted(() => ({ installed: true }))

vi.mock('../../../infra/drawio/screenshot.js', () => ({
  exportViaEmbed: () => Promise.resolve(Buffer.from(EMBED_SVG, 'utf8')),
}))

// executablePath を持たない mock なので、chromium の実行時ガードは「判定できない = 取得済み」で通る。
vi.mock('playwright', () => ({
  chromium: {
    launch: () => Promise.resolve({
      newPage: () => Promise.resolve({
        setContent: () => Promise.resolve(),
        pdf: () => Promise.resolve(PDF_BYTES),
      }),
      close: () => Promise.resolve(),
    }),
  },
}))

vi.mock('../../../infra/playwright/chromium.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ChromiumModule>()
  return { ...actual, isChromiumInstalled: () => Promise.resolve(chromiumState.installed) }
})

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const ICON_ROOT = path.join(PLUGIN_ROOT, 'assets', 'drawio-icons')
const ICON_RESOLVABLE = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'icon-resolvable.drawio')

const CALL: ToolCallContext = { signal: new AbortController().signal }

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function sentenceOf(result: { readonly content?: unknown }): string {
  const content: unknown = result.content
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : ''
}

const temporaryDirectories: string[] = []

function makeTemporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecotv-test-drawio-pdf-'))
  temporaryDirectories.push(directory)
  return directory
}

beforeEach(() => {
  // 未取得ケースで実ダウンロードへ進まないよう、自動取得の opt-in を落としておく。
  vi.stubEnv('PECOTV_AUTO_INSTALL_BROWSER', '')
  chromiumState.installed = true
})

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('drawio_export の兄弟 PDF', () => {
  it('PDF の指定を省略すると、SVG と同じ場所に PDF を書き、結果の file と pdf に載せる', async () => {
    await explains('`drawio_export` が SVG と同時に書き出す PDF のテストです。PDF の指定を省略した場合に、SVG と PDF の両方が書き出され、結果の `file` と `pdf` にそれぞれのパスが入ることを確認します。')
    const directory = givenStepSync('出力先の一時ディレクトリを用意してある', () => makeTemporaryDirectory())
    const svgPath = path.join(directory, 'diagram.drawio.svg')
    const pdfPath = path.join(directory, 'diagram.drawio.pdf')

    const result = await whenStep('PDF を指定せずに drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: svgPath },
      CALL,
    ))

    thenStepSync('結果が file と pdf のパスを持ち、pdfFailed が立たず、文に書き出し先が含まれる', () => {
      expect(result.isError).toBeUndefined()
      expect(structuredOf(result)).toMatchObject({ event: 'drawio.export.done', file: svgPath, pdf: pdfPath, pdfFailed: false })
      expect(sentenceOf(result)).toBe(`wrote SVG to ${svgPath} (PDF: ${pdfPath})`)
    })
    thenStepSync('書き出した SVG が light の配色で、PDF が書き出した PDF の内容になる', () => {
      expect(readFileSync(svgPath, 'utf8')).toContain('color-scheme: light;')
      expect(readFileSync(pdfPath)).toEqual(PDF_BYTES)
    })
  })

  it('pdf: false でも out_path の拡張子が .pdf なら invalid-output-extension で拒否する', async () => {
    await explains('PDF を出力しない指定でも行う、出力先の拡張子の検証のテストです。`pdf: false` かつ `out_path` の拡張子が `.pdf` の場合に、`invalid-output-extension` のエラーを返し、ファイルを書き出さないことを確認します。')
    const outPath = givenStepSync('拡張子が .pdf の出力先がある', () => path.join(makeTemporaryDirectory(), 'diagram.pdf'))

    const result = await whenStep('pdf: false と .pdf の out_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: outPath, pdf: false },
      CALL,
    ))

    thenStepSync('エラーの種類とファイルが無い', () => {
      expect(structuredOf(result)).toMatchObject({ event: 'drawio.export.error', kind: 'invalid-output-extension' })
      expect(existsSync(outPath)).toBe(false)
    })
  })

  it('Chromium 未取得でも out_path の拡張子の確認が先に行われ invalid-output-extension を返す', async () => {
    await explains('Chromium が未取得の環境での、検証の順序のテストです。`out_path` の拡張子が `.pdf` の場合は `invalid-output-extension` を返し、拡張子が正しい場合は `chromium-not-installed` を返すことを確認します。')
    const directory = givenStepSync('Chromium を未取得にして出力先を用意してある', () => {
      chromiumState.installed = false
      return makeTemporaryDirectory()
    })

    const rejected = await whenStep('拡張子が .pdf の out_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: path.join(directory, 'diagram.pdf') },
      CALL,
    ))
    // 対照: 拡張子が正しければ同じ環境で Chromium 未取得として返る（差し替えが働いている）。
    const unavailable = await whenStep('拡張子が .svg の out_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: path.join(directory, 'diagram.svg') },
      CALL,
    ))

    thenStepSync('.pdf は拡張子のエラー、.svg は未取得のエラーになる', () => {
      expect(structuredOf(rejected)).toMatchObject({ event: 'drawio.export.error', kind: 'invalid-output-extension' })
      expect(structuredOf(unavailable)).toMatchObject({ kind: 'chromium-not-installed' })
    })
  })
})
/* eslint-enable security/detect-non-literal-fs-filename */
