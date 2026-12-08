// commands/drawio/export.ts の integration test。embed API は DI の exportSvg スタブで置き換え、icon 解決 → export → color-scheme 固定 → SHA-256 埋め込み → 書き出しを検証する。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { rm as fsRm, writeFile as fsWriteFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DrawioExportRuntimeError,
  drawioExportDefaultDependencies,
  errorToReason,
  executeDrawioExport,
  runDrawioExport,
} from '../../../src/commands/drawio/export.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { SOURCE_HASH_ATTRIBUTE, collectIconReferences, computeSourceHash, readSourceHash } from '../../../src/domain/drawio/export.js'
import { createIconResolver } from '../../../src/infra/drawio/icons.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { readOutput } from '../../_helpers/attach.js'
import { makeStream } from '../../_helpers/talk-directory.js'
import type { CapturedStream } from '../../_helpers/talk-directory.js'
import { explains } from '../../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

const HERE = import.meta.dirname
const PLUGIN_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const ICON_ROOT = path.join(PLUGIN_ROOT, 'assets', 'drawio-icons')
const FIXTURES = path.resolve(HERE, '..', '..', 'fixtures', 'drawio')
const RESOLVABLE_FIXTURE = path.join(FIXTURES, 'icon-resolvable.drawio')
const ICON_INCLUDED_FIXTURE = path.join(FIXTURES, 'icon-included.drawio')
const MINIMAL_FIXTURE = path.join(FIXTURES, 'minimal.drawio')

// editor が返す SVG を模した最小応答。ルートに color-scheme: light dark を持つ。
const EXPORTED_SVG = '<svg xmlns="http://www.w3.org/2000/svg" style="background: transparent; color-scheme: light dark;" width="840px"><g/></svg>'

// write メソッドを持つ stub を直接渡す。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream として narrowing
  return captured as unknown as NodeJS.WritableStream
}

function buildDependencies(overrides: Partial<{
  readonly readFile: (filePath: string) => Promise<string>
  readonly writeFile: (filePath: string, content: string) => Promise<void>
  readonly exportSvg: (xmlString: string) => Promise<string>
  readonly exportPdf: (svg: string, outputPath: string) => Promise<void>
  readonly removeFile: (filePath: string) => Promise<void>
  readonly stdout: NodeJS.WritableStream
  readonly stderr: NodeJS.WritableStream
}> = {}): ReturnType<typeof drawioExportDefaultDependencies> {
  return {
    stdout: overrides.stdout ?? asStream(makeStream()),
    stderr: overrides.stderr ?? asStream(makeStream()),
    readFile: overrides.readFile ?? ((filePath: string) => Promise.resolve(readFileSync(filePath, 'utf8'))),
    writeFile: overrides.writeFile ?? ((filePath: string, content: string) => fsWriteFile(filePath, content, 'utf8')),
    exportSvg: overrides.exportSvg ?? (() => Promise.resolve(EXPORTED_SVG)),
    exportPdf: overrides.exportPdf ?? (() => Promise.resolve()),
    removeFile: overrides.removeFile ?? ((filePath: string) => fsRm(filePath, { force: true })),
  }
}

const temporaryDirectories: string[] = []

function makeTemporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecotv-drawio-export-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
  vi.restoreAllMocks()
})

describe('runDrawioExport', () => {
  it('icon:// を全件 data URI に解決してから export へ渡す', async () => {
    await explains('`runDrawioExport` の `icon://` の解決のテストです。2 件の `icon://` を含む図を書き出す場合に、すべて data URI に置き換えた XML を export へ渡すことを確認します。')
    const { exportSvg, outputPath } = givenStepSync('2 件の icon:// を含む図と export のスタブがある', () => ({
      exportSvg: vi.fn<(xmlString: string) => Promise<string>>(() => Promise.resolve(EXPORTED_SVG)),
      outputPath: path.join(makeTemporaryDirectory(), 'out.svg'),
    }))

    const summary = await whenStep('2 件の icon:// を含む図を書き出す', async () => await runDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
      buildDependencies({ exportSvg }),
    ))

    thenStepSync('summary の iconCount が入力の icon:// の数の 2 件になる', () => {
      const iconCount = collectIconReferences(readFileSync(RESOLVABLE_FIXTURE, 'utf8')).length
      expect(iconCount).toBe(2)
      expect(summary.iconCount).toBe(iconCount)
    })
    thenStepSync('export へ渡された XML に icon:// が残らず、data URI が 2 件ある', () => {
      const passedXml = exportSvg.mock.calls[0]?.[0] ?? ''
      expect(passedXml).not.toContain('icon://')
      expect(passedXml.match(/data:image\/svg\+xml,/g)).toHaveLength(2)
    })
  })

  it('書き出す SVG は color-scheme が light 固定で、入力の合成ハッシュを持つ', async () => {
    await explains('`runDrawioExport` が書き出す SVG のテストです。書き出した SVG が `color-scheme: light;` を持ち、入力と画像から計算した合成ハッシュを持つことを確認します。')
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const summary = await givenStep('図が SVG に書き出されている', async () => await runDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
      buildDependencies(),
    ))

    const written = givenStepSync('書き出した SVG が読まれている', () => readOutput(outputPath))
    const expectedSha = whenStepSync('入力と画像から合成ハッシュを計算する', () => computeSourceHash(
      readFileSync(RESOLVABLE_FIXTURE, 'utf8'),
      createIconResolver(ICON_ROOT),
    ))

    thenStepSync('SVG の color-scheme が light になり、元データのハッシュが書き込まれる', () => {
      expect(written).toContain('color-scheme: light;')
      expect(written).not.toContain('light dark')
    })
    thenStepSync('SVG と summary が同じ合成ハッシュを持ち、summary が出力先を返す', () => {
      expect(readSourceHash(written)).toBe(expectedSha)
      expect(summary.sourceSha256).toBe(expectedSha)
      expect(summary.outputFile).toBe(outputPath)
    })
  })

  it('同一入力・同一 export 応答なら 2 回の出力がバイト一致する', async () => {
    await explains('`runDrawioExport` の再現性のテストです。同じ入力と同じ export の応答で 2 回書き出した場合に、2 つの SVG がバイト単位で一致することを確認します。')
    const { first, second } = givenStepSync('a.svg と b.svg の出力先がある', () => {
      const directory = makeTemporaryDirectory()
      return { first: path.join(directory, 'a.svg'), second: path.join(directory, 'b.svg') }
    })

    await whenStep('同じ入力を a.svg と b.svg に 2 回書き出す', async () => {
      await runDrawioExport(RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: first, printHash: false, pdf: true }, buildDependencies())
      await runDrawioExport(RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: second, printHash: false, pdf: true }, buildDependencies())
    })

    thenStepSync('2 つの SVG がバイト単位で一致する', () => {
      expect(readFileSync(first)).toEqual(readFileSync(second))
    })
  })

  it('--output 省略時は <input>.svg に書き出す', async () => {
    await explains('`runDrawioExport` の出力先の既定値のテストです。出力先を省略した場合に、入力のファイル名に `.svg` を付けたパスへ書き出し、合成ハッシュを含むことを確認します。')
    const directory = makeTemporaryDirectory()
    const inputPath = path.join(directory, 'diagram.drawio')
    await givenStep('最小の図が入力として置かれている', async () => {
      await fsWriteFile(inputPath, readFileSync(MINIMAL_FIXTURE, 'utf8'), 'utf8')
    })

    const summary = await whenStep('出力先を省略して書き出す', async () => await runDrawioExport(inputPath, { icons: ICON_ROOT, output: undefined, printHash: false, pdf: true }, buildDependencies()))

    thenStepSync('出力先が <input>.svg で、合成ハッシュを含む', () => {
      expect(summary.outputFile).toBe(`${inputPath}.svg`)
      expect(readOutput(summary.outputFile)).toContain(SOURCE_HASH_ATTRIBUTE)
    })
  })

  it('解決できない `icon://` があれば、export へ進まず `icon-unresolved` で失敗する', async () => {
    await explains('`runDrawioExport` の `icon://` の検証のテストです。解決できない `icon://` を含む図の場合に、export を呼ばず、`icon-unresolved` で失敗することを確認します。')
    const { exportSvg, outputPath } = givenStepSync('runDrawioExport に渡す入力がある', () => {
      const exportSvg = vi.fn<(xmlString: string) => Promise<string>>(() => Promise.resolve(EXPORTED_SVG))
      const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')
      return { exportSvg, outputPath }
    })

    const rejected = await whenStep('runDrawioExport を呼び、失敗の理由を受け取る', () => rejectionOf(runDrawioExport(
      ICON_INCLUDED_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
      buildDependencies({ exportSvg }),
    )))
    thenStepSync('icon-unresolved の理由で失敗する', () => {
      expect(rejected).toMatchObject({ reason: 'icon-unresolved' })
    })

    thenStepSync('export が呼ばれていない', () => {
      expect(exportSvg).not.toHaveBeenCalled()
    })
  })

  it('`--print-hash` は export と書き出しを行わず、ハッシュだけを返す', async () => {
    await explains('`runDrawioExport` のハッシュだけを返す指定のテストです。`printHash` を指定した場合に、export を呼ばず、ファイルも書き出さず、入力から計算したハッシュを返すことを確認します。')
    const exportSvg = vi.fn<(xmlString: string) => Promise<string>>(() => Promise.resolve(EXPORTED_SVG))
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const input = givenStepSync('runDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: outputPath, printHash: true, pdf: true }, buildDependencies({ exportSvg })] satisfies Parameters<typeof runDrawioExport>)
    const summary = await whenStep('printHash を指定して書き出す', async () => await runDrawioExport(...input))

    thenStepSync('書き出さず、export を呼ばず、sourceSha256 は入力と icon から計算したハッシュと一致する', () => {
      expect(summary.written).toBe(false)
      expect(exportSvg).not.toHaveBeenCalled()
      expect(existsSync(outputPath)).toBe(false)
      expect(summary.sourceSha256).toBe(
        computeSourceHash(readFileSync(RESOLVABLE_FIXTURE, 'utf8'), createIconResolver(ICON_ROOT)),
      )
    })
  })

  it('`--print-hash` は、`icon://` が解決できなくてもハッシュを返す', async () => {
    await explains('`runDrawioExport` のハッシュだけを返す指定のテストです。解決できない `icon://` を含む図でも、解決の判定は export のときに行うため、64 桁の 16 進数のハッシュを返すことを確認します。')
    const input = givenStepSync('runDrawioExport に渡す入力がある', () => [ICON_INCLUDED_FIXTURE, { icons: ICON_ROOT, output: undefined, printHash: true, pdf: true }, buildDependencies()] satisfies Parameters<typeof runDrawioExport>)
    const summary = await whenStep('解決できない icon:// を含む図に printHash を指定して書き出す', async () => await runDrawioExport(...input))

    thenStepSync('ハッシュが 64 桁の 16 進数になる', () => {
      expect(summary.sourceSha256).toMatch(/^[\da-f]{64}$/)
    })
  })

  it('入力ファイルを読めなければ、`input-not-found` で失敗する', async () => {
    await explains('`runDrawioExport` の入力の検証のテストです。存在しない入力ファイルを指定した場合に、`DrawioExportRuntimeError` の例外が発生することを確認します。')
    const { missingInput } = givenStepSync('runDrawioExport に渡す入力がある', () => {
      const missingInput = path.join(makeTemporaryDirectory(), 'missing.drawio')
      return { missingInput }
    })
    const rejected = await whenStep('runDrawioExport を呼び、失敗の理由を受け取る', () => rejectionOf(runDrawioExport(
      missingInput,
      { icons: ICON_ROOT, output: undefined, printHash: false, pdf: true },
      buildDependencies(),
    )))
    thenStepSync('DrawioExportRuntimeError で失敗する', () => {
      expect(rejected).toBeInstanceOf(DrawioExportRuntimeError)
    })
  })

  it('オフラインや Chromium の不在で export に失敗すると、`export-failed` で失敗する', async () => {
    await explains('`runDrawioExport` の export の失敗のテストです。export がネットワークの切断で失敗した場合に、`export-failed` の理由で失敗することを確認します。')
    const { output } = givenStepSync('runDrawioExport に渡す入力がある', () => {
      const output = path.join(makeTemporaryDirectory(), 'out.svg')
      return { output }
    })
    const rejected = await whenStep('runDrawioExport を呼び、失敗の理由を受け取る', () => rejectionOf(runDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output, printHash: false, pdf: true },
      buildDependencies({ exportSvg: () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED')) }),
    )))
    thenStepSync('export-failed の理由で失敗する', () => {
      expect(rejected).toMatchObject({ reason: 'export-failed' })
    })
  })

  it('書き込みに失敗すると、`output-write-failed` で失敗する', async () => {
    await explains('`runDrawioExport` の書き込みの失敗のテストです。書き込みが権限のエラーで失敗した場合に、`output-write-failed` の理由で失敗することを確認します。')
    const { output } = givenStepSync('runDrawioExport に渡す入力がある', () => {
      const output = path.join(makeTemporaryDirectory(), 'out.svg')
      return { output }
    })
    const rejected = await whenStep('runDrawioExport を呼び、失敗の理由を受け取る', () => rejectionOf(runDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output, printHash: false, pdf: true },
      buildDependencies({ writeFile: () => Promise.reject(new Error('EACCES')) }),
    )))
    thenStepSync('output-write-failed の理由で失敗する', () => {
      expect(rejected).toMatchObject({ reason: 'output-write-failed' })
    })
  })
})

describe('executeDrawioExport の結果', () => {
  it('成功時は done の data に file と icons 数を載せる', async () => {
    await explains('`executeDrawioExport` の成功時の結果のテストです。図の書き出しが成功した場合は、`drawio.export.done` のイベントへ出力先と解決したアイコンの数が含まれ、警告が 0 件であることを確認します。')
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: false }, buildDependencies()] satisfies Parameters<typeof executeDrawioExport>)
    const execution = await whenStep('PDF なしで図を書き出す', async () => await executeDrawioExport(...input))

    thenStepSync('done のイベントは出力先とアイコン数 2 を持ち、警告は 0 件になる', () => {
      expect(execution.data).toMatchObject({ event: 'drawio.export.done', file: outputPath, icons: 2 })
      expect(execution.warningCount).toBe(0)
    })
  })

  it('printHash は export を行わず hash の data とハッシュ値だけを返す', async () => {
    await explains('`executeDrawioExport` の `printHash` のテストです。`printHash` を指定した場合に、書き出しを行わず、`drawio.export.hash` のイベントとハッシュ値だけを返し、成果物が空であることを確認します。')
    const execution = await givenStep('printHash が指定されている', async () => await executeDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: undefined, printHash: true, pdf: false },
      buildDependencies(),
    ))

    const expected = whenStepSync('入力から期待するハッシュを計算する', () => computeSourceHash(readFileSync(RESOLVABLE_FIXTURE, 'utf8'), createIconResolver(ICON_ROOT)))
    thenStepSync('hash イベントがハッシュとアイコン数を返し、成果物が空になる', () => {
      expect(execution.sourceSha256).toBe(expected)
      expect(execution.data).toMatchObject({ event: 'drawio.export.hash', icons: 2, sourceSha256: expected })
      expect(execution.artifacts).toEqual([])
    })
  })

  it('解決できない icon は icon-unresolved の runtime error になる', async () => {
    await explains('`executeDrawioExport` の `icon://` の解決のテストです。解決できない `icon://` を含む図を書き出す場合に、`DrawioExportRuntimeError` が発生し、理由が `icon-unresolved` になることを確認します。')
    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [
      ICON_INCLUDED_FIXTURE,
      { icons: ICON_ROOT, output: undefined, printHash: false, pdf: false },
      buildDependencies(),
    ] satisfies Parameters<typeof executeDrawioExport>)
    const error = await whenStep('解決できない icon:// を含む図を書き出して、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioExport(...input)))

    thenStepSync('DrawioExportRuntimeError になり、理由が icon-unresolved になる', () => {
      expect(error).toBeInstanceOf(DrawioExportRuntimeError)
      expect(errorToReason(error)).toBe('icon-unresolved')
    })
  })
})

function pdfStub(): ReturnType<typeof vi.fn<(svg: string, outputPath: string) => Promise<void>>> {
  return vi.fn<(svg: string, outputPath: string) => Promise<void>>(() => Promise.resolve())
}

describe('兄弟 PDF', () => {
  it('標準では、SVG の兄弟の `.pdf` へ、書き出した SVG と同じ内容の SVG を渡す', async () => {
    await explains('兄弟の PDF の書き出しのテストです。PDF の指定を変えない場合に、SVG と同じ場所の `.pdf` を出力先として、書き出した SVG と同じ内容を PDF の生成へ渡すことを確認します。')
    const exportPdf = pdfStub()
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const input = givenStepSync('runDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true }, buildDependencies({ exportPdf })] satisfies Parameters<typeof runDrawioExport>)
    const summary = await whenStep('PDF ありで図を書き出す', async () => await runDrawioExport(...input))

    const pdfPath = path.join(path.dirname(outputPath), 'out.pdf')
    thenStepSync('PDF の生成が兄弟の .pdf を出力先に 1 回呼ばれた', () => {
      expect(exportPdf).toHaveBeenCalledTimes(1)
      expect(exportPdf.mock.calls[0]?.[1]).toBe(pdfPath)
    })
    thenStepSync('PDF の生成へ渡された SVG が、書き出した SVG と同じ内容になる', () => {
      const passedSvg = exportPdf.mock.calls[0]?.[0] ?? ''
      expect(passedSvg).toBe(readOutput(outputPath))
      expect(passedSvg).toContain(SOURCE_HASH_ATTRIBUTE)
      expect(passedSvg).toContain('color-scheme: light;')
    })
    thenStepSync('summary の PDF のパスは出力先と一致し、PDF の失敗は無く、警告は 0 件になる', () => {
      expect(summary).toMatchObject({ pdfFile: pdfPath, pdfFailed: false, warningCount: 0 })
    })
  })

  it('`pdf: false` では PDF を生成せず、既存の兄弟の PDF にも触れない', async () => {
    await explains('兄弟の PDF の書き出しのテストです。`pdf: false` を指定した場合に、PDF の生成と削除を呼ばず、既存の PDF が変わらず、終了コードが 0 であることを確認します。')
    const exportPdf = pdfStub()
    const removeFile = vi.fn<(filePath: string) => Promise<void>>(() => Promise.resolve())
    const directory = makeTemporaryDirectory()
    const outputPath = path.join(directory, 'out.svg')
    const stalePdf = path.join(directory, 'out.pdf')
    await givenStep('前回の PDF が置かれている', async () => {
      await fsWriteFile(stalePdf, '%PDF-old', 'utf8')
    })

    const execution = await whenStep('pdf: false で図を書き出す', async () => await executeDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: false },
      buildDependencies({ exportPdf, removeFile }),
    ))

    thenStepSync('PDF の生成と削除が呼ばれず、前回の PDF が変わらない', () => {
      expect(exportPdf).not.toHaveBeenCalled()
      expect(removeFile).not.toHaveBeenCalled()
      expect(readFileSync(stalePdf, 'utf8')).toBe('%PDF-old')
    })
    thenStepSync('成果物が SVG だけになり、結果が pdf なし・失敗なし・警告 0 件を返す', () => {
      expect(execution.artifacts).toEqual([outputPath])
      // eslint-disable-next-line unicorn/no-null -- PDF を出さないときの `pdf: null` を pin する
      expect(execution.data).toMatchObject({ pdf: null, pdfFailed: false, warnings: 0 })
    })
  })

  it('PDF 生成に失敗しても SVG は残り、pdf: null / pdfFailed / warnings 1 になる', async () => {
    await explains('`executeDrawioExport` の PDF の生成に失敗した場合のテストです。PDF の生成が失敗した場合に、SVG を残し、結果が `pdf: null`・`pdfFailed: true`・警告 1 件になり、標準エラー出力へ警告を表示することを確認します。')
    const stderr = makeStream('stderr')
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true }, buildDependencies({ stderr: asStream(stderr), exportPdf: () => Promise.reject(new Error('chromium crashed')) })] satisfies Parameters<typeof executeDrawioExport>)
    const execution = await whenStep('PDF の生成が失敗する状態で図を書き出す', async () => await executeDrawioExport(...input))

    thenStepSync('SVG が残っている', () => {
      expect(existsSync(outputPath)).toBe(true)
    })
    thenStepSync('結果の data は PDF 失敗（pdf が null、警告 1 件）を示し、成果物は SVG だけで、PDF のパスは無い', () => {
      expect(execution.data).toMatchObject({
        event: 'drawio.export.done',
        file: outputPath,
        // eslint-disable-next-line unicorn/no-null -- CLI の --json で PDF 失敗時に `pdf: null` を pin する
        pdf: null,
        pdfFailed: true,
        warnings: 1,
      })
      expect(execution.artifacts).toEqual([outputPath])
      expect(execution.pdfFile).toBeUndefined()
      expect(execution.warningCount).toBe(1)
    })
    thenStepSync('標準エラー出力に PDF 失敗の警告（chromium crashed）が出る', () => {
      expect(stderr.chunks.join('')).toContain('warning: PDF export failed: chromium crashed')
    })
  })

  it('PDF の生成に失敗したら、前回の兄弟の PDF を削除する', async () => {
    await explains('兄弟の PDF の生成に失敗した場合のテストです。前回の PDF があるときに PDF の生成が失敗した場合に、古い PDF を削除し、SVG は残ることを確認します。')
    const directory = makeTemporaryDirectory()
    const outputPath = path.join(directory, 'out.svg')
    const stalePdf = path.join(directory, 'out.pdf')
    await givenStep('前回の PDF が置かれている', async () => {
      await fsWriteFile(stalePdf, '%PDF-old', 'utf8')
    })

    await whenStep('PDF の生成が失敗する状態で図を書き出す', async () => {
      await runDrawioExport(
        RESOLVABLE_FIXTURE,
        { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
        buildDependencies({ exportPdf: () => Promise.reject(new Error('boom')) }),
      )
    })

    thenStepSync('前回の PDF が消え、SVG が残っている', () => {
      expect(existsSync(stalePdf)).toBe(false)
      expect(existsSync(outputPath)).toBe(true)
    })
  })

  it('前回の PDF を削除できなくても、PDF の失敗 1 件にまとめ、標準エラー出力だけで知らせる', async () => {
    await explains('兄弟の PDF の削除に失敗した場合のテストです。PDF の生成と削除が失敗した場合に、警告を 1 件にまとめ、終了コード 3 で、削除できなかったことを標準エラー出力へ表示することを確認します。')
    const stderr = makeStream('stderr')
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true }, buildDependencies({
      stderr: asStream(stderr),
      exportPdf: () => Promise.reject(new Error('boom')),
      removeFile: () => Promise.reject(new Error('EACCES')),
    })] satisfies Parameters<typeof executeDrawioExport>)
    const execution = await whenStep('PDF の生成も前回の PDF の削除も失敗する状態で図を書き出す', async () => await executeDrawioExport(...input))

    thenStepSync('削除の失敗が警告に数えられず、JSON のキーも増えていない', () => {
      // 削除失敗は独立した警告に数えない（JSON のキーも増やさない）。
      // eslint-disable-next-line unicorn/no-null -- PDF 失敗時の `pdf: null` を pin する
      expect(execution.data).toEqual(expect.objectContaining({ pdf: null, pdfFailed: true, warnings: 1 }))
      expect(Object.keys(execution.data).toSorted(compareStrings)).toEqual(['event', 'file', 'icons', 'pdf', 'pdfFailed', 'sourceSha256', 'warnings'])
      expect(execution.warningCount).toBe(1)
    })
    thenStepSync('標準エラー出力に削除できなかった旨がある', () => {
      expect(stderr.chunks.join('')).toContain('cannot remove the previous PDF')
    })
  })

  it('多重拡張子は末尾だけを置き換える（`diagram.drawio.svg` は `diagram.drawio.pdf` になる）', async () => {
    await explains('兄弟の PDF のパスの決め方のテストです。出力先が `diagram.drawio.svg` の場合に、末尾の拡張子だけを置き換え、`diagram.drawio.pdf` に書き出すことを確認します。')
    const exportPdf = pdfStub()
    const directory = makeTemporaryDirectory()

    const input = givenStepSync('runDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: path.join(directory, 'diagram.drawio.svg'), printHash: false, pdf: true }, buildDependencies({ exportPdf })] satisfies Parameters<typeof runDrawioExport>)
    const summary = await whenStep('出力先を diagram.drawio.svg にして書き出す', async () => await runDrawioExport(...input))

    thenStepSync('PDF のパスが diagram.drawio.pdf になる', () => {
      expect(summary.pdfFile).toBe(path.join(directory, 'diagram.drawio.pdf'))
      expect(exportPdf.mock.calls[0]?.[1]).toBe(path.join(directory, 'diagram.drawio.pdf'))
    })
  })

  it('拡張子だけのファイル名（`-o .svg`）は置き換えず、`.svg.pdf` として書き出す', async () => {
    await explains('兄弟の PDF のパスの決め方のテストです。出力先が `.svg` の場合に、拡張子を置き換えず、`.svg.pdf` に書き出すことを確認します。')
    const exportPdf = pdfStub()
    const directory = makeTemporaryDirectory()

    const input = givenStepSync('runDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: path.join(directory, '.svg'), printHash: false, pdf: true }, buildDependencies({ exportPdf })] satisfies Parameters<typeof runDrawioExport>)
    const summary = await whenStep('出力先を .svg にして書き出す', async () => await runDrawioExport(...input))

    thenStepSync('出力先が .svg なら、PDF のパスが .svg.pdf になる', () => {
      expect(summary.outputFile).toBe(path.join(directory, '.svg'))
      expect(summary.pdfFile).toBe(path.join(directory, '.svg.pdf'))
    })
  })

  it('出力先を省略すると、`<input>.svg` の兄弟の `<input>.pdf` に書き出す', async () => {
    await explains('兄弟の PDF のパスの決め方のテストです。出力先を省略した場合に、入力のファイル名に `.pdf` を付けたパスへ PDF を書き出すことを確認します。')
    const exportPdf = pdfStub()
    const directory = makeTemporaryDirectory()
    const inputPath = path.join(directory, 'diagram.drawio')
    await givenStep('最小の図が入力として置かれている', async () => {
      await fsWriteFile(inputPath, readFileSync(MINIMAL_FIXTURE, 'utf8'), 'utf8')
    })

    const summary = await whenStep('出力先を省略して PDF ありで書き出す', async () => await runDrawioExport(inputPath, { icons: ICON_ROOT, output: undefined, printHash: false, pdf: true }, buildDependencies({ exportPdf })))

    thenStepSync('PDF のパスが、入力に .pdf を付けた形になる', () => {
      expect(summary.pdfFile).toBe(path.join(directory, 'diagram.drawio.pdf'))
    })
  })

  it('`-o` の拡張子が `.pdf` なら、入力を読む前に `invalid-output-extension` で止まる', async () => {
    await explains('`runDrawioExport` の出力先の拡張子の検証のテストです。`-o` に `.PDF` の拡張子を指定した場合に、入力を読まず、`invalid-output-extension` の使い方の誤りで失敗することを確認します。')
    const { readFile, outputPath } = givenStepSync('runDrawioExport に渡す入力がある', () => {
      const readFile = vi.fn<(filePath: string) => Promise<string>>(() => Promise.resolve(''))
      const outputPath = path.join(makeTemporaryDirectory(), 'diagram.PDF')
      return { readFile, outputPath }
    })

    const rejected = await whenStep('runDrawioExport を呼び、失敗の理由を受け取る', () => rejectionOf(runDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
      buildDependencies({ readFile }),
    )))
    thenStepSync('DrawioExportUsageError になり、理由が invalid-output-extension になる', () => {
      expect(rejected).toMatchObject({ name: 'DrawioExportUsageError', reason: 'invalid-output-extension' })
    })
    thenStepSync('入力が読まれていない', () => {
      expect(readFile).not.toHaveBeenCalled()
    })
  })

  it('`pdf: false` でも `-o` に `.pdf` を指定すると拒否し、`.svg` の指定を案内する', async () => {
    await explains('`runDrawioExport` の出力先の拡張子の検証のテストです。`pdf: false` でも `-o` に `.pdf` を指定した場合に、拒否してファイルを作らず、`.svg` など別の拡張子を案内することを確認します。')
    const outputPath = givenStepSync('.pdf の出力先がある', () => path.join(makeTemporaryDirectory(), 'diagram.pdf'))

    const rejected = await whenStep('pdf: false で出力先を .pdf にして書き出し、拒否された理由を受け取る', async () => await rejectionOf(runDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: false },
      buildDependencies(),
    )))

    thenStepSync('使い方の誤りで、.svg など別の拡張子を案内する文言になる', () => {
      expect(rejected).toMatchObject({ name: 'DrawioExportUsageError', reason: 'invalid-output-extension' })
      const message = rejected instanceof Error ? rejected.message : ''
      expect(message).toContain('so use an extension such as .svg')
      expect(message).not.toContain('--no-pdf')
    })
    thenStepSync('出力先のファイルが作られていない', () => {
      expect(existsSync(outputPath)).toBe(false)
    })
  })

  it('`--print-hash` は PDF を生成せず、hash のイベントのキーは従来のままにする', async () => {
    await explains('`executeDrawioExport` の `--print-hash` のテストです。`--print-hash` を指定した場合に、PDF の生成を呼ばず、結果のキーが `event`・`file`・`icons`・`sourceSha256` だけで、終了コード 0 であることを確認します。')
    const exportPdf = pdfStub()

    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: undefined, printHash: true, pdf: true }, buildDependencies({ exportPdf })] satisfies Parameters<typeof executeDrawioExport>)
    const execution = await whenStep('PDF ありで printHash を指定して実行する', async () => await executeDrawioExport(...input))

    thenStepSync('PDF の生成が呼ばれず、結果のキーと成果物が従来どおりに残る', () => {
      expect(exportPdf).not.toHaveBeenCalled()
      expect(Object.keys(execution.data).toSorted(compareStrings)).toEqual(['event', 'file', 'icons', 'sourceSha256'])
      expect(execution.artifacts).toEqual([])
    })
  })
})

describe('executeDrawioExport の PDF', () => {
  it('done の data に pdf / pdfFailed / warnings が載り、PDF のパスが返る', async () => {
    await explains('`executeDrawioExport` の PDF の結果のテストです。PDF の生成が成功した場合は、`drawio.export.done` のイベントへ PDF のパスと `pdfFailed: false`、警告 0 件が含まれることを確認します。')
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [RESOLVABLE_FIXTURE, { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true }, buildDependencies()] satisfies Parameters<typeof executeDrawioExport>)
    const execution = await whenStep('PDF ありで図を書き出す', async () => await executeDrawioExport(...input))

    thenStepSync('done のイベントは PDF のパスを持ち、PDF の失敗は無く、警告は 0 件になる', () => {
      expect(execution.data).toMatchObject({
        event: 'drawio.export.done',
        file: outputPath,
        pdf: path.join(path.dirname(outputPath), 'out.pdf'),
        pdfFailed: false,
        warnings: 0,
      })
    })
  })

  it('pdf: false は exportPdf を呼ばない', async () => {
    await explains('`executeDrawioExport` の `pdf: false` のテストです。`pdf: false` を指定した場合に、PDF の生成を呼び出さないことを確認します。')
    const { stderr, exportPdf, outputPath } = givenStepSync('PDF 生成のスタブと出力先がある', () => ({
      stderr: makeStream('stderr'),
      exportPdf: pdfStub(),
      outputPath: path.join(makeTemporaryDirectory(), 'out.svg'),
    }))

    await whenStep('pdf: false で図を書き出す', async () => {
      await executeDrawioExport(
        RESOLVABLE_FIXTURE,
        { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: false },
        buildDependencies({ stderr: asStream(stderr), exportPdf }),
      )
    })

    thenStepSync('PDF の生成が呼ばれていない', () => {
      expect(exportPdf).not.toHaveBeenCalled()
    })
  })

  it('PDF 失敗は stderr に warning を出す', async () => {
    await explains('`executeDrawioExport` の PDF の警告のテストです。PDF の生成が失敗した場合は、標準エラー出力へ失敗の理由つきの警告を表示し、PDF のパスは表示せず、警告が 1 件になることを確認します。')
    const stderr = makeStream('stderr')
    const outputPath = path.join(makeTemporaryDirectory(), 'out.svg')

    const execution = await givenStep('理由つきで PDF の生成が失敗する図の書き出しを行う', async () => await executeDrawioExport(
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
      buildDependencies({ stderr: asStream(stderr), exportPdf: () => Promise.reject(new Error('forced PDF failure')) }),
    ))

    const written = whenStepSync('標準エラー出力の内容を取り出す', () => stderr.chunks.join(''))
    thenStepSync('警告の文言に理由があり、PDF のパスが無く、警告が 1 件になる', () => {
      expect(written).toContain('warning: PDF export failed: forced PDF failure')
      expect(written).not.toContain('.pdf')
      expect(execution.warningCount).toBe(1)
    })
  })

  it('出力が .pdf なら invalid-output-extension で成果物を残さない', async () => {
    await explains('`executeDrawioExport` の出力先の拡張子の検証のテストです。出力先に `.pdf` を指定した場合に、理由が `invalid-output-extension` のエラーになり、ファイルを作成しないことを確認します。')
    const outputPath = path.join(makeTemporaryDirectory(), 'diagram.pdf')

    const input = givenStepSync('executeDrawioExport に渡す入力がある', () => [
      RESOLVABLE_FIXTURE,
      { icons: ICON_ROOT, output: outputPath, printHash: false, pdf: true },
      buildDependencies(),
    ] satisfies Parameters<typeof executeDrawioExport>)
    const error = await whenStep('出力先を .pdf にして図を書き出し、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioExport(...input)))

    thenStepSync('理由が invalid-output-extension で、ファイルが作られていない', () => {
      expect(errorToReason(error)).toBe('invalid-output-extension')
      expect(existsSync(outputPath)).toBe(false)
    })
  })
})

describe('drawioExportDefaultDependencies', () => {
  it('既定の `writeFile` は、親ディレクトリを作ってから書き込む', async () => {
    await explains('`drawioExportDefaultDependencies` の `writeFile` のテストです。存在しない親ディレクトリを含むパスを渡した場合に、親ディレクトリを作ってから、渡した内容を書き込むことを確認します。')
    const dependencies = givenStepSync('既定の依存がある', () => drawioExportDefaultDependencies())
    const nested = path.join(makeTemporaryDirectory(), 'a', 'b', 'out.svg')

    await whenStep('存在しない親ディレクトリの下へ書き込む', async () => {
      await dependencies.writeFile(nested, '<svg/>')
    })

    thenStepSync('書き込んだ SVG が入れ子のパスに残る', () => {
      expect(readFileSync(nested, 'utf8')).toBe('<svg/>')
    })
  })

  it('既定の `removeFile` は、存在しないファイルでも成功する', async () => {
    await explains('`drawioExportDefaultDependencies` の `removeFile` のテストです。存在しないファイルのパスを渡した場合に、エラーにならず、`undefined` で成功することを確認します。')
    const dependencies = givenStepSync('既定の依存がある', () => drawioExportDefaultDependencies())
    const missingPdf = givenStepSync('存在しない PDF のパスがある', () => path.join(makeTemporaryDirectory(), 'missing.pdf'))

    const rejected = await whenStep('存在しないファイルを削除する', async () => await rejectionOf(dependencies.removeFile(missingPdf)))

    thenStepSync('エラーにならない', () => {
      expect(rejected).toBeUndefined()
    })
  })
})
/* eslint-enable security/detect-non-literal-fs-filename */
