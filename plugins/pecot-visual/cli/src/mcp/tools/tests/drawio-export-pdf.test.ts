// drawio_export の兄弟 PDF に関する応答形のコンポーネント統合テスト。drawio.test.ts は module を mock しない前提のため、embed export を差し替える本テストは分ける。
// PECOTV_FORCE_PDF_FAIL の判定は実装のまま通し、Chromium の取得済み判定だけは引数確認との順序を観測するため差し替え可能にしてある（標準は取得済み）。

/* eslint-disable security/detect-non-literal-fs-filename -- mkdtemp で作った一時ディレクトリ配下のみ */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as ChromiumModule from '../../../infra/playwright/chromium.js'
import type { ToolCallContext } from '../../server.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { verifies } from '../../../../tests/_helpers/verifies.js'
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
  it('PDF の指定を省略すると、SVG と同じ場所に PDF を書き、結果の file と pdf に載せる', async (context) => {
    await verifies(context, 'PV-DRAWIO-EXPORT-01')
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

  it('PECOTV_FORCE_PDF_FAIL=1 では SVG だけを残し、成功のまま pdfFailed と警告を返す', async (context) => {
    await verifies(context, 'PV-DRAWIO-EXPORT-04')
    await explains('PDF の出力に失敗した場合の、`drawio_export` の結果のテストです。`PECOTV_FORCE_PDF_FAIL=1` を指定した場合に、SVG だけが残り、成功のまま `pdfFailed` と警告が返され、前回の PDF が削除されることを確認します。')
    const { svgPath, pdfPath } = givenStepSync('PDF を強制的に失敗させ、前回の PDF を置いてある', () => {
      vi.stubEnv('PECOTV_FORCE_PDF_FAIL', '1')
      const directory = makeTemporaryDirectory()
      const pdfPath = path.join(directory, 'out.pdf')
      // 前回の PDF は今回の失敗で消え、成果物と取り違えられない。
      writeFileSync(pdfPath, '%PDF-old')
      return { svgPath: path.join(directory, 'out.svg'), pdfPath }
    })

    const result = await whenStep('PDF の失敗する状態で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: svgPath },
      CALL,
    ))
    const structured = structuredOf(result)

    thenStepSync('成功のまま pdfFailed と警告が返る', () => {
      expect(result.isError).toBeUndefined()
      // eslint-disable-next-line unicorn/no-null -- CLI の --json と同形性を保つため PDF 失敗時は null を pin する
      expect(structured).toMatchObject({ event: 'drawio.export.done', file: svgPath, pdf: null, pdfFailed: true })
      expect(sentenceOf(result)).toBe(`wrote SVG to ${svgPath} (1 warnings; see warnings)`)
      expect(structured).toMatchObject({ warnings: [expect.stringContaining('PDF export failed: forced PDF failure')] })
      expect(structured).not.toHaveProperty('stderr')
    })
    thenStepSync('SVG が残り、前回の PDF が消えた', () => {
      expect(existsSync(svgPath)).toBe(true)
      expect(existsSync(pdfPath)).toBe(false)
    })
  })

  it('pdf: false では PDF を書かず、既存の PDF にも触れない', async (context) => {
    await verifies(context, 'PV-DRAWIO-EXPORT-02')
    await explains('PDF を出力しない指定の、`drawio_export` のテストです。`pdf: false` を指定した場合に、PDF が書き出されず、同じ場所にある既存の PDF も変更されないことを確認します。')
    const { svgPath, pdfPath } = givenStepSync('既存の PDF を置いた出力先を用意してある', () => {
      const directory = makeTemporaryDirectory()
      const pdfPath = path.join(directory, 'out.pdf')
      writeFileSync(pdfPath, '%PDF-old')
      return { svgPath: path.join(directory, 'out.svg'), pdfPath }
    })

    const result = await whenStep('pdf: false で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: svgPath, pdf: false },
      CALL,
    ))

    thenStepSync('結果の pdf が null でメッセージが SVG だけを示す', () => {
      // eslint-disable-next-line unicorn/no-null -- PDF を出さないときの `pdf: null` を pin する
      expect(structuredOf(result)).toMatchObject({ file: svgPath, pdf: null, pdfFailed: false })
      expect(sentenceOf(result)).toBe(`wrote SVG to ${svgPath}`)
    })
    thenStepSync('既存の PDF が変わっていない', () => {
      expect(readFileSync(pdfPath, 'utf8')).toBe('%PDF-old')
    })
  })

  it('out_path の拡張子が .pdf なら invalid-output-extension で何も書かない', async (context) => {
    await verifies(context, 'PV-DRAWIO-EXPORT-06')
    await explains('出力先の拡張子を検証する、`drawio_export` のテストです。`out_path` の拡張子が `.pdf` の場合に、`invalid-output-extension` のエラーを返し、ファイルを書き出さないことを確認します。')
    const outPath = givenStepSync('拡張子が .pdf の出力先がある', () => path.join(makeTemporaryDirectory(), 'diagram.pdf'))

    const result = await whenStep('拡張子が .pdf の out_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: outPath },
      CALL,
    ))

    thenStepSync('invalid-output-extension のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'drawio.export.error', kind: 'invalid-output-extension' })
    })
    thenStepSync('ファイルが書き出されていない', () => {
      expect(existsSync(outPath)).toBe(false)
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
