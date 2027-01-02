/**
@module-tag component-integration
*/
// drawio_export のハンドラのコンポーネント統合テスト。embed export・ブラウザ・ダウンロードはテストダブルに差し替える。
// tools/list を通した契約は src/mcp/tests/contract.test.ts が持つ。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { drawioExportDefaultDependencies } from '../../../commands/drawio/export.js'
import type * as ChromiumModule from '../../../infra/playwright/chromium.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import { chromiumDefaultDependencies } from '../_shared.js'
import { drawioExportTool as drawioExportDefinition, handleDrawioExport } from '../drawio-export.js'
import { CALL, CANCELLED, dataOf, sentenceOf, structuredOf } from './_call.js'
import { ICON_INCLUDED, ICON_RESOLVABLE, ICON_ROOT, MINIMAL, useDrawioDirectories } from './_drawio.js'
import { withOutputCheck } from './_output.js'

testFeature('PV-MCP-DRAWIO_EXPORT')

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

const makeTemporaryDirectory = useDrawioDirectories()

// SVG の書き出しをテストダブルに替えて drawio_export を呼び、書き出しに渡った図の内容を控える。
async function exportWithDoubles(toolArguments: Readonly<Record<string, unknown>>): Promise<{ readonly result: Readonly<Record<string, unknown>>, readonly exportedXml: readonly string[] }> {
  const exportedXml: string[] = []
  const result = await handleDrawioExport({ ...toolArguments, pdf: false }, CALL, undefined, {
    chromium: chromiumDefaultDependencies(),
    export: {
      ...drawioExportDefaultDependencies(),
      exportSvg: (xml) => {
        exportedXml.push(xml)
        return Promise.resolve('<svg xmlns="http://www.w3.org/2000/svg"/>')
      },
    },
  })
  return { result, exportedXml }
}

beforeEach(() => {
  browser.isAvailable = true
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('drawio_export', () => {
  it('icons_dir が相対なら invalid-path で弾く', async () => {
    await explains('`drawio_export` のアイコンのディレクトリの検証のテストです。`icons_dir` に相対パスを指定した場合に、`invalid-path` のエラーと、該当する指定の一覧を返すことを確認します。')
    const toolArguments = givenStepSync('相対パスの icons_dir を指定した引数がある', () => ({ input_path: ICON_RESOLVABLE, icons_dir: 'assets/drawio-icons' }))
    const result = await whenStep('相対パスの icons_dir で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      toolArguments,
      CALL,
    ))

    thenStepSync('invalid-path のエラーで、該当する icons_dir の指定が返り、detail が文と一致する', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['icons_dir=assets/drawio-icons'])
    })
  })

  it('icons_dir が空文字なら、invalid-path で弾き、missing-icons-root は返さない', async () => {
    await explains('`drawio_export` のアイコンのディレクトリの検証のテストです。`icons_dir` が空文字の場合に、`invalid-path` のエラーを返し、`missing-icons-root` は返さないことを確認します。')
    const toolArguments = givenStepSync('空文字の icons_dir を指定した引数がある', () => ({ input_path: ICON_RESOLVABLE, icons_dir: '' }))
    const result = await whenStep('空文字の icons_dir で drawio_export を呼ぶ', async () => drawioExportTool.handler(toolArguments, CALL))

    thenStepSync('invalid-path のエラーが返り、invalidPaths に空の icons_dir の指定が入り、detail が文と一致する', () => {
      const structured = structuredOf(result)
      expect(result.isError).toBe(true)
      expect(structured['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['icons_dir='])
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(structuredOf(result)['detail']).toBe(sentenceOf(result))
    })
  })

  it('icons_dir 省略時は plugin-root 同梱のカタログを既定に使う', async () => {
    await explains('`drawio_export` のアイコンのディレクトリの既定値のテストです。`icons_dir` を省略した場合に、プラグインに同梱されたカタログが使われ、明示した場合と同じ図の内容が SVG の書き出しに渡ることを確認します。')
    const exportArguments = givenStepSync('icons_dir を明示した引数と、省略した引数がある', () => ({
      explicit: { input_path: ICON_RESOLVABLE, icons_dir: ICON_ROOT, out_path: path.join(makeTemporaryDirectory(), 'out.svg') },
      omitted: { input_path: ICON_RESOLVABLE, out_path: path.join(makeTemporaryDirectory(), 'out.svg') },
    }))
    const explicit = await whenStep('icons_dir を明示して drawio_export を呼ぶ', async () => exportWithDoubles(exportArguments.explicit))
    const omitted = await whenStep('icons_dir を省略して drawio_export を呼ぶ', async () => exportWithDoubles(exportArguments.omitted))

    thenStepSync('省略時もエラーが無く、書き出しに渡る図の内容が明示時と同じになる', () => {
      expect(structuredOf(omitted.result)).not.toHaveProperty('kind')
      expect(omitted.exportedXml).toEqual([expect.stringContaining('data:image/svg+xml,')])
      expect(omitted.exportedXml).toEqual(explicit.exportedXml)
    })
  })

  it('icons_dir を明示すれば既定より優先される', async () => {
    await explains('`drawio_export` のアイコンのディレクトリの優先順位のテストです。`icons_dir` に空のディレクトリを明示した場合に、既定のカタログは使われず、`icon-unresolved` のエラーになることを確認します。')
    const exportArguments = givenStepSync('アイコンの無い空のディレクトリを icons_dir に指定した引数がある', () => ({
      input_path: ICON_RESOLVABLE, icons_dir: makeTemporaryDirectory(), out_path: path.join(makeTemporaryDirectory(), 'out.svg'),
    }))
    const empty = await whenStep('空の icons_dir で drawio_export を呼ぶ', async () => exportWithDoubles(exportArguments))

    thenStepSync('アイコンが解決されず、SVG の書き出しに進まない', () => {
      expect(structuredOf(empty.result)).toMatchObject({ kind: 'icon-unresolved' })
      expect(empty.exportedXml).toEqual([])
    })
  })

  it('CLAUDE_PLUGIN_ROOT を別ルートへ向けても、既定の icons root は同梱のまま', async () => {
    await explains('`drawio_export` の既定のアイコンのディレクトリのテストです。`CLAUDE_PLUGIN_ROOT` がカタログを持たない別のディレクトリを指す場合も、同梱のカタログが使われ、既定の場合と同じ図の内容が SVG の書き出しに渡ることを確認します。')
    // npx で起動したサーバに渡る CLAUDE_PLUGIN_ROOT は、アセットを持たない入れたプラグインのディレクトリを指す。
    const exportArguments = givenStepSync('icons_dir を省略した引数がある', () => ({ input_path: ICON_RESOLVABLE, out_path: path.join(makeTemporaryDirectory(), 'out.svg') }))
    const bundled = await whenStep('CLAUDE_PLUGIN_ROOT を変えずに drawio_export を呼ぶ', async () => exportWithDoubles(exportArguments))
    whenStepSync('CLAUDE_PLUGIN_ROOT をカタログの無いディレクトリへ向ける', () => {
      vi.stubEnv('CLAUDE_PLUGIN_ROOT', makeTemporaryDirectory())
    })
    const fromFakeRoot = await whenStep('向け先を変えて drawio_export を呼ぶ', async () => exportWithDoubles(exportArguments))

    thenStepSync('向け先を変えても、書き出しに渡る図の内容が同じになる', () => {
      expect(structuredOf(fromFakeRoot.result)).not.toHaveProperty('kind')
      expect(fromFakeRoot.exportedXml).toEqual(bundled.exportedXml)
    })
  })

  it('解決できない icon:// があると、kind icon-unresolved で返す', async () => {
    await explains('`drawio_export` のアイコンの検証のテストです。解決できない `icon://` を含む入力の場合に、`icon-unresolved` のエラーを返すことを確認します。')
    const toolArguments = givenStepSync('解決できない icon:// を含む図の引数がある', () => ({ input_path: ICON_INCLUDED, icons_dir: ICON_ROOT, out_path: path.join(makeTemporaryDirectory(), 'out.svg') }))
    const result = await whenStep('解決できない icon:// を含む図で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      toolArguments,
      CALL,
    ))

    thenStepSync('icon-unresolved のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'drawio.export.error', kind: 'icon-unresolved' })
    })
  })

  it('入力ファイルが無いと、kind input-not-found で返す', async () => {
    await explains('`drawio_export` の入力ファイルの検証のテストです。`input_path` で存在しないファイルを指定した場合に、`input-not-found` のエラーを返すことを確認します。')
    const toolArguments = givenStepSync('存在しない input_path を指定した引数がある', () => ({ input_path: path.join(makeTemporaryDirectory(), 'missing.drawio'), icons_dir: ICON_ROOT }))
    const result = await whenStep('存在しない input_path で drawio_export を呼ぶ', async () => drawioExportTool.handler(
      toolArguments,
      CALL,
    ))

    thenStepSync('input-not-found のエラーが返る', () => {
      expect(structuredOf(result)).toMatchObject({ event: 'drawio.export.error', kind: 'input-not-found' })
    })
  })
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

describe('取り消し済みの呼び出し', () => {
  it('drawio_export の呼び出しが取り消されていると、ファイルを作成しない', async () => {
    await explains('`drawio_export` の呼び出しの取り消しのテストです。取り消し済みの呼び出しを処理した場合に、結果のファイルを作成しないことを確認します。')
    const output = givenStepSync('有効な入力と、まだ存在しない出力先がある', () => {
      return path.join(makeTemporaryDirectory(), 'flow.svg')
    })

    const result = await whenStep('取り消し済みの呼び出しとしてツールを実行する', async () => await handleDrawioExport({ input_path: MINIMAL, out_path: output, pdf: false }, CANCELLED, undefined, {
      chromium: chromiumDefaultDependencies(),
      export: {
        ...drawioExportDefaultDependencies(),
        exportSvg: () => Promise.resolve('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      },
    }))

    thenStepSync('取り消しのエラーになり、出力先にファイルが存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('abort')
      expect(existsSync(output)).toBe(false)
    })
  })
})
