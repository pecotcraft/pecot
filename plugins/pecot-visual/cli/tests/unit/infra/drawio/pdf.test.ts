/**
@module-tag component-integration
*/
// exportPdf (SVG → 1 ページ PDF) のコンポーネント統合テスト。playwright の launch を mock し、印刷に渡す引数と書き出しの順序だけを見る。
// 実 Chromium での PDF の中身は features/pv-mcp-drawio-export.feature が確かめる。

/* eslint-disable security/detect-non-literal-fs-filename -- mkdtemp で作った一時ディレクトリ配下のみ */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { explains } from '../../../_helpers/explains.js'
import { testFeature } from '../../../_helpers/test-feature.js'
import { rejectionOf } from '../../../_helpers/rejection.js'
import { givenStep, thenStep, whenStep } from '../../../_helpers/step.js'

testFeature('PV-MCP-DRAWIO_EXPORT')

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200.5px" height="120px"><text>日本語</text></svg>'
const PDF_BYTES = Buffer.from('%PDF-1.4 stub')

interface PdfOptions {
  readonly width?: string
  readonly height?: string
  readonly printBackground?: boolean
  readonly pageRanges?: string
}

function mockPlaywright(pdfImpl: () => Promise<Buffer> = () => Promise.resolve(PDF_BYTES)) {
  const setContent = vi.fn<(html: string, options: Readonly<{ timeout?: number }>) => Promise<void>>(() => Promise.resolve())
  const pdf = vi.fn<(options: Readonly<PdfOptions>) => Promise<Buffer>>(pdfImpl)
  const newPage = vi.fn(() => Promise.resolve({ setContent, pdf }))
  const close = vi.fn(() => Promise.resolve())
  const launch = vi.fn(() => Promise.resolve({ newPage, close }))
  vi.doMock('playwright', () => ({ chromium: { launch } }))
  return { launch, setContent, pdf, close }
}

const temporaryDirectories: string[] = []

function makeTemporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecotv-pdf-'))
  temporaryDirectories.push(directory)
  return directory
}

describe('exportPdf', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllEnvs()
  })

  afterEach(() => {
    vi.doUnmock('playwright')
    vi.useRealTimers()
    for (const directory of temporaryDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('SVG の寸法を切り上げ、1 ページ目だけを背景つきで印刷し、結果をファイルに書き出す', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。幅 `200.5px` の SVG を渡した場合に、寸法を `201px` と `120px` に切り上げて 1 ページ目を背景つきで印刷し、結果を出力先に書き込み、ブラウザを 1 回閉じることを確認します。')
    const { pdf, setContent, close, exportPdf, outputPath } = await givenStep('Playwright のテストダブルと、幅が小数の px の SVG と、存在しない出力先がある', async () => {
      const { pdf, setContent, close } = mockPlaywright()
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const outputPath = path.join(makeTemporaryDirectory(), 'nested', 'out.pdf')
      return { pdf, setContent, close, exportPdf, outputPath }
    })

    await whenStep('SVG を PDF に書き出す', async () => exportPdf(SVG, outputPath))

    await thenStep('寸法を切り上げて 1 ページ目を背景つきで印刷し、結果を出力先に書き込み、ブラウザを 1 回閉じる', () => {
      expect(pdf).toHaveBeenCalledWith({
        width: '201px',
        height: '120px',
        printBackground: true,
        pageRanges: '1',
      })
      const [html, options] = setContent.mock.calls[0] ?? ['', {}]
      expect(html).toContain(SVG)
      expect(html).toContain('@page{margin:0}')
      expect(html).toContain('overflow:hidden')
      expect(html).toContain('svg{display:block}')
      expect(options.timeout).toBe(60_000)
      expect(close).toHaveBeenCalledTimes(1)
      expect(readFileSync(outputPath)).toEqual(PDF_BYTES)
    })
  })

  it('PECOTV_FORCE_PDF_FAIL に 1 を指定すると、Playwright を起動せずに失敗し、何も書き出さない', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。`PECOTV_FORCE_PDF_FAIL=1` の場合に、`forced PDF failure` の例外が発生し、Playwright の起動と出力ディレクトリの作成は行わないことを確認します。')
    const { launch, exportPdf, directory } = await givenStep('PDF の強制失敗の指定と、Playwright のテストダブルと、存在しない出力ディレクトリがある', async () => {
      vi.stubEnv('PECOTV_FORCE_PDF_FAIL', '1')
      const { launch } = mockPlaywright()
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const directory = path.join(makeTemporaryDirectory(), 'out')
      return { launch, exportPdf, directory }
    })

    const error = await whenStep('SVG を PDF に書き出す', async () => rejectionOf(exportPdf(SVG, path.join(directory, 'out.pdf'))))

    await thenStep('強制失敗の例外が発生し、Playwright を起動せず、何も書き出さない', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/forced PDF failure \(PECOTV_FORCE_PDF_FAIL=1\)/))
      expect(launch).not.toHaveBeenCalled()
      expect(existsSync(directory)).toBe(false)
    })
  })

  it('SVG の寸法を読み取れない場合は、Playwright を起動せずに失敗する', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。幅が `100%` のように px でない SVG を渡した場合に、`is not a positive px value` を含む例外が発生し、Playwright を起動しないことを確認します。')
    const { launch, exportPdf, outputPath } = await givenStep('Playwright のテストダブルと、幅が px でない SVG の書き出し先がある', async () => {
      const { launch } = mockPlaywright()
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')

      const outputPath = path.join(makeTemporaryDirectory(), 'out.pdf')
      return { launch, exportPdf, outputPath }
    })

    const error = await whenStep('寸法を読み取れない SVG を PDF に書き出す', async () => rejectionOf(exportPdf('<svg width="100%" height="10px"/>', outputPath)))

    await thenStep('寸法が正の px の値でないという例外が発生し、Playwright を起動しない', () => {
      expect(error).toHaveProperty('message', expect.stringMatching(/is not a positive px value/))
      expect(launch).not.toHaveBeenCalled()
    })
  })

  it('印刷に失敗した場合は、出力ディレクトリを作成せず、ブラウザを閉じる', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。印刷が `print failed` で失敗する場合に、同じ例外が発生し、ブラウザを 1 回閉じて、出力ディレクトリを作成しないことを確認します。')
    const { close, exportPdf, directory } = await givenStep('印刷が失敗する Playwright のテストダブルと、存在しない出力ディレクトリがある', async () => {
      const { close } = mockPlaywright(() => Promise.reject(new Error('print failed')))
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const directory = path.join(makeTemporaryDirectory(), 'out')
      return { close, exportPdf, directory }
    })

    const error = await whenStep('SVG を PDF に書き出す', async () => rejectionOf(exportPdf(SVG, path.join(directory, 'out.pdf'))))

    await thenStep('印刷の失敗と同じ例外が発生し、ブラウザを 1 回閉じ、出力ディレクトリは作成しない', () => {
      expect(error).toHaveProperty('message', expect.stringContaining('print failed'))
      expect(close).toHaveBeenCalledTimes(1)
      expect(existsSync(directory)).toBe(false)
    })
  })

  it('印刷が上限の時間内に終わらない場合は、失敗する', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。印刷が終わらない状態で 60 秒経過した場合に、`did not finish within 60s` を含む例外が発生し、ブラウザは 1 回閉じて出力ファイルは作成しないことを確認します。')
    const { close, exportPdf, outputPath } = await givenStep('終わらない印刷をする Playwright のテストダブルと、時計のテストダブルと、出力先がある', async () => {
      vi.useFakeTimers()
      const { close } = mockPlaywright(() => new Promise<Buffer>(() => { /* 返らない印刷 */ }))
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const outputPath = path.join(makeTemporaryDirectory(), 'out.pdf')
      return { close, exportPdf, outputPath }
    })

    const settled = await whenStep('SVG の書き出しを始め、時間を 60 秒進める', async () => {
      const pending = (async () => {
        try {
          await exportPdf(SVG, outputPath)
          return 'resolved'
        }
        catch (error: unknown) {
          return error instanceof Error ? error.message : 'non-error'
        }
      })()
      await vi.advanceTimersByTimeAsync(60_000)
      return await pending
    })

    await thenStep('60 秒で終わらなかったという例外が発生し、ブラウザを 1 回閉じ、出力ファイルは作成しない', () => {
      expect(settled).toMatch(/did not finish within 60s/)
      expect(close).toHaveBeenCalledTimes(1)
      expect(existsSync(outputPath)).toBe(false)
    })
  })
})
/* eslint-enable security/detect-non-literal-fs-filename */
