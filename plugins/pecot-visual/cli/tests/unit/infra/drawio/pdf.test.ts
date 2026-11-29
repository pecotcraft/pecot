// exportPdf (SVG → 1 ページ PDF) の単体テスト。
// 実 Playwright 起動は重いため playwright の launch を mock し、印刷に渡す引数と
// 書き出しの順序だけを検証する。実 Chromium での PDF の中身は tests/e2e 側が持つ。

/* eslint-disable security/detect-non-literal-fs-filename -- mkdtemp で作った一時ディレクトリ配下のみ */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { explains } from '../../../_helpers/explains.js'
import { step, stepSync } from '../../../_helpers/step.js'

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
    const { pdf, setContent, close, outputPath } = await step('偽の Playwright で SVG を PDF に書き出す', async () => {
      const { pdf, setContent, close } = mockPlaywright()
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const outputPath = path.join(makeTemporaryDirectory(), 'nested', 'out.pdf')

      await exportPdf(SVG, outputPath)
      return { pdf, setContent, close, outputPath }
    })

    stepSync('印刷の引数・ページの HTML・ブラウザの終了・書き出したファイルを比べる', () => {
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
    const { launch, exportPdf, directory } = await step('PDF の強制失敗を指定して exportPdf を読み込む', async () => {
      vi.stubEnv('PECOTV_FORCE_PDF_FAIL', '1')
      const { launch } = mockPlaywright()
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const directory = path.join(makeTemporaryDirectory(), 'out')
      return { launch, exportPdf, directory }
    })

    await step('Playwright を起動せず、何も書き出さないことを比べる', async () => {
      await expect(exportPdf(SVG, path.join(directory, 'out.pdf'))).rejects.toThrow(/forced PDF failure \(PECOTV_FORCE_PDF_FAIL=1\)/)

      expect(launch).not.toHaveBeenCalled()
      expect(existsSync(directory)).toBe(false)
    })
  })

  it('SVG の寸法を読み取れない場合は、Playwright を起動せずに失敗する', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。幅が `100%` のように px でない SVG を渡した場合に、`is not a positive px value` を含む例外が発生し、Playwright を起動しないことを確認します。')
    const { launch, exportPdf, outputPath } = await step('寸法を読み取れない SVG を渡す準備をする', async () => {
      const { launch } = mockPlaywright()
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')

      const outputPath = path.join(makeTemporaryDirectory(), 'out.pdf')
      return { launch, exportPdf, outputPath }
    })

    await step('Playwright を起動せずに失敗することを比べる', async () => {
      await expect(exportPdf('<svg width="100%" height="10px"/>', outputPath))
        .rejects.toThrow(/is not a positive px value/)
      expect(launch).not.toHaveBeenCalled()
    })
  })

  it('印刷に失敗した場合は、出力ディレクトリを作成せず、ブラウザを閉じる', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。印刷が `print failed` で失敗する場合に、同じ例外が発生し、ブラウザを 1 回閉じて、出力ディレクトリを作成しないことを確認します。')
    const { close, exportPdf, directory } = await step('印刷が失敗する偽の Playwright で exportPdf を読み込む', async () => {
      const { close } = mockPlaywright(() => Promise.reject(new Error('print failed')))
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const directory = path.join(makeTemporaryDirectory(), 'out')
      return { close, exportPdf, directory }
    })

    await step('出力ディレクトリが無く、ブラウザを閉じたことを比べる', async () => {
      await expect(exportPdf(SVG, path.join(directory, 'out.pdf'))).rejects.toThrow('print failed')

      expect(close).toHaveBeenCalledTimes(1)
      expect(existsSync(directory)).toBe(false)
    })
  })

  it('印刷が上限の時間内に終わらない場合は、失敗する', async () => {
    await explains('SVG から 1 ページの PDF を書き出す `exportPdf` のテストです。印刷が終わらない状態で 60 秒経過した場合に、`did not finish within 60s` を含む例外が発生し、ブラウザは 1 回閉じて出力ファイルは作成しないことを確認します。')
    await step('印刷が返らない状況で時間を進めて、時間切れの失敗を比べる', async () => {
      vi.useFakeTimers()
      const { close } = mockPlaywright(() => new Promise<Buffer>(() => { /* 返らない印刷 */ }))
      const { exportPdf } = await import('../../../../src/infra/drawio/pdf.js')
      const outputPath = path.join(makeTemporaryDirectory(), 'out.pdf')

      const settled = (async () => {
        try {
          await exportPdf(SVG, outputPath)
          return 'resolved'
        }
        catch (error: unknown) {
          return error instanceof Error ? error.message : 'non-error'
        }
      })()
      await vi.advanceTimersByTimeAsync(60_000)

      await expect(settled).resolves.toMatch(/did not finish within 60s/)

      expect(close).toHaveBeenCalledTimes(1)
      expect(existsSync(outputPath)).toBe(false)
    })
  })
})
/* eslint-enable security/detect-non-literal-fs-filename */
