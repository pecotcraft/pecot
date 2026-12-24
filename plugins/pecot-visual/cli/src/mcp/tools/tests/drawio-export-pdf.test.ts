// drawio_export の兄弟 PDF に関する応答形のコンポーネント統合テスト。drawio.test.ts は module を mock しない前提のため、embed export を差し替える本テストは分ける。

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

const browser = vi.hoisted(() => ({ isAvailable: true }))

vi.mock('../../../infra/drawio/screenshot.js', () => ({
  exportViaEmbed: () => Promise.resolve(Buffer.from(EMBED_SVG, 'utf8')),
}))

vi.mock('playwright', () => ({
  chromium: {
    launch: () => browser.isAvailable
      ? Promise.resolve({
          newPage: () => Promise.resolve({
            setContent: () => Promise.resolve(),
            pdf: () => Promise.resolve(PDF_BYTES),
          }),
          close: () => Promise.resolve(),
        })
      : Promise.reject(new Error('browserType.launch: Executable doesn\'t exist at /fake')),
  },
}))

vi.mock('../../../infra/playwright/chromium.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ChromiumModule>()
  return {
    ...actual,
    // eslint-disable-next-line unicorn/no-null -- SpawnResult の signal は null を取る契約
    installChromium: () => Promise.resolve({ exitCode: 1, signal: null, stdout: '', stderr: 'download failed', timedOut: false }),
  }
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
  browser.isAvailable = true
})

afterEach(() => {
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

  it('ブラウザが無くても、out_path の拡張子の確認を先に行い、invalid-output-extension を返す', async () => {
    await explains('ブラウザが無い環境での、検証の順序のテストです。`out_path` の拡張子が `.pdf` の場合は `invalid-output-extension` を返します。拡張子が正しい場合は `chromium-install-failed` を返します。')
    const directory = givenStepSync('ブラウザが無く、ダウンロードも失敗する', () => {
      browser.isAvailable = false
      return makeTemporaryDirectory()
    })

    const rejected = await whenStep('拡張子が .pdf の out_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: path.join(directory, 'diagram.pdf') },
      CALL,
    ))
    // 対照: 拡張子が正しければ同じ環境でダウンロードの失敗として返る（差し替えが働いている）。
    const unavailable = await whenStep('拡張子が .svg の out_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: path.join(directory, 'diagram.svg') },
      CALL,
    ))

    thenStepSync('.pdf は拡張子のエラー、.svg はダウンロードの失敗になる', () => {
      expect(structuredOf(rejected)).toMatchObject({ event: 'drawio.export.error', kind: 'invalid-output-extension' })
      expect(structuredOf(unavailable)).toMatchObject({ kind: 'chromium-install-failed' })
    })
  })
})
/* eslint-enable security/detect-non-literal-fs-filename */
