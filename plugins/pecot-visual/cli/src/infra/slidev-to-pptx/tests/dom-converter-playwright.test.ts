/**
@module-tag component-integration
*/
// @vitest-environment jsdom
/* eslint-disable unicorn/name-replacements -- jsdom で変換し tmpdir へ書く */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { defaultExportToPptxOptions, timeouts, type ExportToPptxOptions } from '../../../domain/slidev-to-pptx/config.js'
import { convertSlide, injectDomToPptx } from '../dom-converter.js'
import { FakePage } from './support/fake-playwright.js'
import { makeLogger } from './support/logger.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

async function reportRejection(promise: Readonly<Promise<unknown>>, sink: (reason: unknown) => void): Promise<void> {
  sink(await rejectionOf(promise))
}

describe('injectDomToPptx', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('スクリプトを注入した後は、evaluate で定義の有無を 1 回だけ確認し、waitForFunction を使わない', async () => {
    await explains('dom-to-pptx のスクリプトをページへ注入する `injectDomToPptx` のテストです。注入の直後に `window.domToPptx` が定義されている場合に、`evaluate` を 1 回だけ呼び、`waitForFunction` は呼ばないことを確認します。')
    const { page, waitForFunction } = givenStepSync('注入の直後に domToPptx を定義するページがある', () => {
      const page = new FakePage()
      page.scriptInjectionTriggers.push(() => {
        vi.stubGlobal('domToPptx', { exportToPptx: () => Promise.resolve() })
      })
      return { page, waitForFunction: vi.spyOn(page, 'waitForFunction') }
    })
    await whenStep('dom-to-pptx のスクリプトを注入する', async () => {
      await injectDomToPptx(page.asPage(), '/path/to/dom-to-pptx.bundle.js')
    })
    thenStepSync('スクリプトが 1 回注入され、evaluate が 1 回呼ばれ、waitForFunction は呼ばれていない', () => {
      expect(page.scriptTagCalls).toStrictEqual([{ path: '/path/to/dom-to-pptx.bundle.js' }])
      expect(page.evaluateCalls).toHaveLength(1)
      expect(waitForFunction).not.toHaveBeenCalled()
    })
  })

  it('注入後に window.domToPptx が存在しない場合は、待機せずに例外を発生させる', async () => {
    await explains('スクリプトを注入しても `window.domToPptx` が定義されない場合のテストです。待機せずに、定義されていないことを示すメッセージの例外が発生し、`evaluate` が 1 回だけ呼ばれることを確認します。')
    const page = givenStepSync('domToPptx を定義しないページがある', () => new FakePage())
    const error = await whenStep('スクリプトを注入する', async () => await rejectionOf(injectDomToPptx(page.asPage(), '/lib.js')))
    thenStepSync('未定義を示すメッセージの例外が発生し、evaluate が 1 回だけ呼ばれている', () => {
      expect(error).toEqual(expect.objectContaining({
        message: expect.stringContaining('dom-to-pptx was injected but window.domToPptx is not defined (an exception in the script, or it was registered through AMD define)'),
      }))
      expect(page.evaluateCalls).toHaveLength(1)
    })
  })

  it('ページが応答しない場合でも、timeouts.domToPptxInject の 1 ミリ秒前までは失敗しない', async () => {
    await explains('ページが応答しない場合の、注入処理のタイムアウトのテストです。上限の時間（`timeouts.domToPptxInject`）の 1 ミリ秒前までは失敗しないことを確認します。')
    const { page, rejected } = givenStepSync('タイマーのテストダブルと応答しないページがある', () => {
      vi.useFakeTimers()
      const page = new FakePage()
      page.evaluate = async () => new Promise<never>(() => { /* 返らない */ })
      return { page, rejected: vi.fn() }
    })
    await whenStep('応答しないページへの注入を開始し、上限の 1 ミリ秒前まで時間を進める', async () => {
      void reportRejection(injectDomToPptx(page.asPage(), '/lib.js'), rejected)
      await vi.advanceTimersByTimeAsync(timeouts.domToPptxInject - 1)
    })
    thenStepSync('上限の前はまだ失敗していない', () => {
      expect(rejected).not.toHaveBeenCalled()
    })
  })

  it('ページが応答しない場合は、timeouts.domToPptxInject に達した時点で処理を打ち切る', async () => {
    await explains('ページが応答しない場合の、注入処理のタイムアウトのテストです。上限に達した時点で 30 秒を超えた旨の例外が発生し、タイマーが残らないことを確認します。')
    const page = givenStepSync('タイマーのテストダブルと応答しないページがある', () => {
      vi.useFakeTimers()
      const page = new FakePage()
      page.evaluate = async () => new Promise<never>(() => { /* 返らない */ })
      return page
    })
    const error = await whenStep('応答しないページへの注入を開始し、上限まで時間を進めて終了を待つ', async () => {
      const injected = rejectionOf(injectDomToPptx(page.asPage(), '/lib.js'))
      await vi.advanceTimersByTimeAsync(timeouts.domToPptxInject)
      return await injected
    })
    thenStepSync('30 秒超過の例外が発生し、タイマーが残っていない', () => {
      expect(error).toStrictEqual(new Error('dom-to-pptx injection did not finish within 30 s'))
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('注入が成功した場合と失敗した場合のどちらでも、タイムアウト用のタイマーを残さない', async () => {
    await explains('注入処理が終わった後のタイマーのテストです。注入に失敗した場合と成功した場合のどちらでも、保留中のタイマーが 0 件になることを確認します。')
    const page = givenStepSync('タイマーのテストダブルとページがある', () => {
      vi.useFakeTimers()
      return new FakePage()
    })
    const failure = await whenStep('domToPptx が未定義のまま注入して失敗させる', async () => await rejectionOf(injectDomToPptx(page.asPage(), '/lib.js')))
    const afterFailure = whenStepSync('失敗した後のタイマーの数を読む', () => vi.getTimerCount())
    await whenStep('domToPptx を定義して注入を成功させる', async () => {
      page.scriptInjectionTriggers.push(() => {
        vi.stubGlobal('domToPptx', { exportToPptx: () => Promise.resolve() })
      })
      await injectDomToPptx(page.asPage(), '/lib.js')
    })
    thenStepSync('失敗後と成功後のタイマーが 0 件で、失敗は domToPptx の未定義による', () => {
      expect(failure).toEqual(expect.objectContaining({ message: expect.stringContaining('window.domToPptx is not defined') }))
      expect(afterFailure).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    })
  })
})

// exportToPptx に渡したスライドを返す関数を作成する
function captureSlide(html: string, css: string): () => Element {
  const captured: Element[] = []
  vi.stubGlobal('domToPptx', {
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- DOM 要素の test 内 stub
    exportToPptx: (slide: Readonly<Element>): Promise<Blob> => {
      captured.push(slide)
      return Promise.resolve(new Blob([new Uint8Array([1])]))
    },
  })
  document.body.innerHTML = `<style>${css}</style><div class="slidev-page" style="display:block">${html}</div>`
  return () => {
    const [slide] = captured
    if (slide === undefined) throw new Error('exportToPptx が呼び出されていません')
    return slide
  }
}

describe('convertSlide', () => {
  let outDir: string

  beforeAll(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), 'pecotv-convertSlide-'))
  })

  afterAll(async () => {
    await rm(outDir, { recursive: true, force: true })
  })

  beforeEach(() => {
    document.body.replaceChildren()
    // window.domToPptx を整える
    vi.stubGlobal('domToPptx', {
      exportToPptx: async (): Promise<Blob> => {
        const buf = new Uint8Array([1, 2, 3, 4])
        return new Blob([buf], { type: 'application/octet-stream' })
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('letter-spacing を持つテキストと http のリンクを収集し、PPTX ファイルを書き出す', async () => {
    await explains('スライドを PPTX に変換する `convertSlide` のテストです。`letter-spacing` を持つ文字列と `https` のリンクを収集して結果に含め、`#` から始まるリンクは除外して、PPTX ファイルを書き出すことを確認します。')
    const { page, logger } = givenStepSync('letter-spacing の文字列とリンクを持つスライドがある', () => {
      document.body.innerHTML = `
      <div class="slidev-page" style="display:block">
        <p style="letter-spacing: 1.4px; font-size: 14px;">spaced text</p>
        <a href="https://example.com">EXAMPLE</a>
        <a href="#anchor">SKIP</a>
      </div>
    `
      return { page: new FakePage(), logger: makeLogger() }
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 100, 'slide-', outDir, logger, defaultExportToPptxOptions))
    const written = await whenStep('書き出された PPTX を読む', async () => await readFile(result.pptxPath))
    thenStepSync('PPTX のパスが slide-100.pptx で、中身が空でない', () => {
      expect(result.pptxPath).toBe(path.join(outDir, 'slide-100.pptx'))
      expect(written.length).toBeGreaterThan(0)
    })
    thenStepSync('letter-spacing とリンクが収集され、SKIP の href は含まれていない', () => {
      expect(result.letterSpacingMap['spaced text']).toEqual({ letterSpacing: '1.4px', fontSize: '14px' })
      expect(result.hrefMap['EXAMPLE']).toBe('https://example.com')
      expect(result.hrefMap['SKIP']).toBeUndefined()
    })
    thenStepSync('letter-spacing と href-map の収集件数が verbose ログに出ている', () => {
      expect(logger.verbose).toHaveBeenCalledWith(expect.stringContaining('letter-spacing'))
      expect(logger.verbose).toHaveBeenCalledWith(expect.stringContaining('href-map'))
    })
  })

  it('targetSelector を指定した場合は、最初の可視スライドではなく指定した要素を変換する', async () => {
    await explains('変換対象のスライドを `targetSelector` で指定する場合のテストです。最初のスライドではなく指定した要素が `exportToPptx` に渡され、`hrefMap` にも指定した要素のリンクだけが入ることを確認します。')
    const exportedIds: string[] = []
    givenStepSync('2 つのスライドと、渡された要素の id を記録する exportToPptx がある', () => {
      document.body.innerHTML = `
      <div class="print-slide-container" id="001-01"><div class="slidev-page" id="first" style="display:block"><a href="https://first.example">FIRST</a></div></div>
      <div class="print-slide-container" id="002-01"><div class="slidev-page" id="second" style="display:block"><a href="https://second.example">SECOND</a></div></div>
    `
      vi.stubGlobal('domToPptx', {
        // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- DOM 要素の test 内 stub
        exportToPptx: async (element: Readonly<Element>): Promise<Blob> => {
          exportedIds.push(element.id)
          return new Blob([new Uint8Array([1])])
        },
      })
    })
    const result = await whenStep('2 つ目のスライドを targetSelector で指定して変換する', async () => await convertSlide(new FakePage().asPage(), 201, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions, {
      targetSelector: '[id="002-01"] .slidev-page',
    }))
    thenStepSync('変換された要素が second だけで、hrefMap が second の分だけになっている', () => {
      expect(exportedIds).toStrictEqual(['second'])
      expect(result.hrefMap).toStrictEqual({ SECOND: 'https://second.example' })
    })
  })

  it('targetSelector に一致する要素が存在しない場合は、セレクタを含むエラーで失敗する', async () => {
    await explains('`targetSelector` に一致する要素が存在しない場合のテストです。セレクタを含むメッセージの例外が発生することを確認します。')
    givenStepSync('対象のセレクタに一致しないスライドがある', () => {
      document.body.innerHTML = '<div class="slidev-page" style="display:block"><span></span></div>'
    })
    const error = await whenStep('存在しない targetSelector を指定して変換する', async () => await rejectionOf(convertSlide(new FakePage().asPage(), 301, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions, {
      targetSelector: '[id="003-01"] .slidev-page',
    })))
    thenStepSync('セレクタを含むメッセージの例外が発生している', () => {
      expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining('slide #301: target slide not found: [id="003-01"] .slidev-page') }))
    })
  })

  it('exportOptions に fileName と skipDownload を加えて、exportToPptx へ渡す', async () => {
    await explains('`convertSlide` に渡した出力オプション（`exportOptions`）の扱いのテストです。疑似要素やフォント埋め込みの設定に、`fileName` と `skipDownload: true` を加えた内容が `exportToPptx` に 1 回渡されることを確認します。')
    // 疑似要素・フォント埋め込みの設定は page.evaluate の引数に載せて渡す。ここが落ちると
    // envHash だけが変わって出力は変わらない (= キャッシュ全ミスなのに結果が同じ) 状態になる。
    const received: Record<string, unknown>[] = []
    const { page, exportOptions } = givenStepSync('渡された出力オプションを記録する exportToPptx とフォント設定がある', () => {
      vi.stubGlobal('domToPptx', {
        // 第 1 引数の Element は mutable 型のため readonly 化できない。受け取るのは第 2 引数だけ。
        exportToPptx: async (...args: readonly unknown[]): Promise<Blob> => {
          received.push(args[1] as Record<string, unknown>)
          return new Blob([new Uint8Array([1])], { type: 'application/octet-stream' })
        },
      })
      document.body.innerHTML = '<div class="slidev-page" style="display:block"><span>x</span></div>'
      const exportOptions = {
        includePseudoElements: false,
        autoEmbedFonts: false,
        fonts: [{ name: 'Display Sans', weight: 400, url: 'https://example.invalid/display.woff2' }],
      } as const
      return { page: new FakePage(), exportOptions }
    })

    await whenStep('フォント設定付きの出力オプションでスライドを変換する', async () => {
      await convertSlide(page.asPage(), 500, 'slide-', outDir, makeLogger(), exportOptions)
    })

    thenStepSync('exportToPptx に、fileName と skipDownload を加えた出力オプションが 1 回渡されている', () => {
      expect(received).toHaveLength(1)
      expect(received[0]).toStrictEqual({
        ...exportOptions,
        fileName: 'slide-500.pptx',
        skipDownload: true,
      })
    })
  })

  it('exportOptions に skipDownload: false が含まれていても、skipDownload は true になる', async () => {
    await explains('出力オプションに `skipDownload: false` と別の `fileName` が含まれている場合のテストです。`exportToPptx` には `skipDownload: true` と、変換結果に合わせた `fileName` が渡されることを確認します。')
    // ExportToPptxOptions 型の変数経由では excess property check が働かず、spread が後ろにあるとページ側でダウンロードが始まる。後勝ちを固定する。
    const received: Record<string, unknown>[] = []
    const { page, contaminated } = givenStepSync('skipDownload: false を含む出力オプションがある', () => {
      vi.stubGlobal('domToPptx', {
        // 第 1 引数の Element は mutable 型のため readonly 化できない。受け取るのは第 2 引数だけ。
        exportToPptx: async (...args: readonly unknown[]): Promise<Blob> => {
          received.push(args[1] as Record<string, unknown>)
          return new Blob([new Uint8Array([1])], { type: 'application/octet-stream' })
        },
      })
      document.body.innerHTML = '<div class="slidev-page" style="display:block"><span>x</span></div>'
      const contaminated = {
        ...defaultExportToPptxOptions,
        fileName: 'contaminated.pptx',
        skipDownload: false,
      } as ExportToPptxOptions
      return { page: new FakePage(), contaminated }
    })

    await whenStep('汚れた出力オプションでスライドを変換する', async () => {
      await convertSlide(page.asPage(), 7, 'slide-', outDir, makeLogger(), contaminated)
    })

    thenStepSync('skipDownload が true、fileName が slide-7.pptx に上書きされている', () => {
      expect(received[0]?.['skipDownload']).toBe(true)
      expect(received[0]?.['fileName']).toBe('slide-7.pptx')
    })
  })

  it.for([
    { name: 'SVG', url: 'https://example.invalid/figure', type: 'image/svg+xml; charset=utf-8', expected: 'data:image/svg+xml;charset=utf-8;base64,PHN2Zy8+' },
    { name: '表示の範囲を # で指定した SVG', url: 'https://example.invalid/figure#part', type: 'image/svg+xml', expected: 'data:image/svg+xml;base64,PHN2Zy8+#part' },
    { name: 'PNG', url: 'https://example.invalid/figure', type: 'image/png', expected: 'https://example.invalid/figure' },
    { name: '取得できない画像', url: 'https://example.invalid/figure', type: undefined, expected: 'https://example.invalid/figure' },
  ])('$name を img と背景に指定すると、SVG だけを data: の URL に置き換えて exportToPptx へ渡す', async ({ url, type, expected }) => {
    await explains('`convertSlide` が `exportToPptx` に渡す画像の URL のテストです。`img` 要素と `background-image` の SVG だけを `data:` の URL に置き換え、URL の `#` より後の指定は維持することを確認します。ほかの画像と取得できない画像の URL は変更しません。')
    const received: string[] = []
    givenStepSync('同じ画像を img と背景に指定したスライドがある', () => {
      vi.stubGlobal('fetch', () => type === undefined ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['<svg/>'], { type })) }))
      vi.stubGlobal('domToPptx', {
        // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- DOM 要素の test 内 stub
        exportToPptx: (slide: Readonly<Element>): Promise<Blob> => {
          received.push(slide.querySelector('img')?.src ?? '', slide.querySelector('div')?.style.backgroundImage ?? '')
          return Promise.resolve(new Blob([new Uint8Array([1])]))
        },
      })
      document.body.innerHTML = `<div class="slidev-page" style="display:block"><img src="${url}"><div style="background-image: url(${url})"></div></div>`
    })
    await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('img と背景の URL が、期待する URL になっている', () => {
      expect(received).toStrictEqual([expected, `url("${expected}")`])
    })
  })

  it.for([
    { name: '写真', ok: true, type: 'image/png', expected: 'url(&quot;data:image/png;base64,cA==&quot;)' },
    { name: 'HTML のエラーページ', ok: true, type: 'text/html', expected: undefined },
    { name: '404 の応答の画像', ok: false, type: 'image/png', expected: undefined },
  ])('グラデーションを重ねた背景の URL が $name を返すと、画像を取得できたときだけ、背景を 1 つの SVG にして exportToPptx へ渡す', async ({ ok, type, expected }) => {
    await explains('グラデーションと画像を重ねた `background-image` を、`convertSlide` が 1 つの SVG の画像に置き換えるテストです。画像を取得できた場合だけ置き換え、画像でない応答とエラーの応答では、元の背景を維持することを確認します。')
    const layers = 'linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.7)), url("https://example.invalid/photo")'
    const received: string[] = []
    givenStepSync('グラデーションと画像を重ねた背景の要素がある', () => {
      vi.stubGlobal('fetch', () => Promise.resolve({ ok, blob: () => Promise.resolve(new Blob(['p'], { type })) }))
      vi.stubGlobal('domToPptx', {
        // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- DOM 要素の test 内 stub
        exportToPptx: (slide: Readonly<Element>): Promise<Blob> => {
          received.push(slide.querySelector('div')?.style.backgroundImage ?? '')
          return Promise.resolve(new Blob([new Uint8Array([1])]))
        },
      })
      document.body.innerHTML = `<div class="slidev-page" style="display:block"><div style='background-image: ${layers}'></div></div>`
    })
    await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('画像を取得できたときは画像を含む SVG に、ほかのときは元の背景になっている', () => {
      const svg = /^url\("data:image\/svg\+xml;base64,([^"]+)"\)$/.exec(received[0] ?? '')?.[1]
      if (expected === undefined) expect(received).toStrictEqual([layers])
      else expect(atob(svg ?? '')).toContain(expected)
    })
  })

  it('svg 要素の背景にグラデーションと画像を重ねても、エラーにせず、元の背景のまま exportToPptx へ渡す', async () => {
    await explains('`offsetWidth` を持たない `svg` 要素の背景のテストです。この要素の背景でグラデーションと画像を重ねても、`convertSlide` が例外を発生させず、背景を置き換えないことを確認します。')
    const layers = 'linear-gradient(rgba(0, 0, 0, 0.2), rgba(0, 0, 0, 0.7)), url("https://example.invalid/photo")'
    const received: string[] = []
    givenStepSync('グラデーションと画像を重ねた背景の svg 要素がある', () => {
      vi.stubGlobal('fetch', () => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['p'], { type: 'image/png' })) }))
      vi.stubGlobal('domToPptx', {
        // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- DOM 要素の test 内 stub
        exportToPptx: (slide: Readonly<Element>): Promise<Blob> => {
          received.push(slide.querySelector('svg')?.style.backgroundImage ?? '')
          return Promise.resolve(new Blob([new Uint8Array([1])]))
        },
      })
      document.body.innerHTML = `<div class="slidev-page" style="display:block"><svg style='background-image: ${layers}'></svg></div>`
    })
    await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 8, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('svg 要素の背景が、元の背景のままになっている', () => {
      expect(received).toStrictEqual([layers])
    })
  })

  describe('::before と ::after の背景の画像', () => {
    const photo = 'data:image/png;base64,cA=='
    afterEach(() => {
      vi.restoreAllMocks()
    })
    const decoration = `content: ""; position: absolute; left: 0; top: 0; width: 40px; height: 16px; background-image: url("${photo}")`

    it.for([
      { name: '空の文字列', content: '""', expected: '' },
      { name: '改行を含む文字列', content: String.raw`"A\a B"`, expected: 'A\nB' },
      { name: '引用符を含む文字列', content: String.raw`"\"A\""`, expected: '"A"' },
    ])('見出しの装飾の content が$name でも、アニメーションのある見出しの中で、文字を 1 つの要素にまとめ、装飾を画像の要素に置き換える', async ({ content, expected }) => {
      await explains('見出しの `::before` の背景に画像を指定した場合の、`convertSlide` のテストです。見出しの文字は 1 つの要素にまとめ、画像はその要素の外に配置することを確認します。どちらもアニメーションを指定した見出しの中に残し、1 回のクリックで同時に表示されるようにします。')
      const slideOf = givenStepSync('アニメーションのある見出しに、画像を背景に指定した装飾がある', () => captureSlide(
        '<h2 data-pptx-animation="fade-in">売上の<b>内訳</b></h2>',
        `h2 { position: relative } h2::before { ${decoration}; content: ${content} }`,
      ))
      const result = await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
      thenStepSync('見出しの中に、文字の要素と、画像を含む装飾の要素が 1 つずつある', () => {
        const heading = slideOf().querySelector('h2')
        expect([...heading?.childNodes ?? []].map(child => child.textContent)).toStrictEqual(['売上の内訳', expected])
        expect(heading?.querySelector(':scope > div:last-child > img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/)
        expect(result.elementErrors).toStrictEqual([])
      })
    })

    it.for([
      { name: '幅に余裕の無い 1 行の文字', outcome: '折り返しを無効にする', lines: [20], width: 20, expected: 'nowrap' },
      { name: '幅に余裕のある 1 行の文字', outcome: '折り返しの指定を変更しない', lines: [20], width: 50, expected: 'unset' },
      { name: '2 行に折り返す文字', outcome: '折り返しの指定を変更しない', lines: [80, 40], width: 80, expected: 'unset' },
    ])('装飾の content が $name のとき、$outcome', async ({ lines, width, expected }) => {
      await explains('装飾の `content` の文字を、PPTX でもスライドと同じ行数にするテストです。テキストボックスの幅に余裕が無い 1 行の文字だけに `white-space: nowrap` を指定し、幅に余裕のある文字と、折り返す文字の配置は維持することを確認します。')
      const slideOf = givenStepSync('文字のある装飾に、画像を背景に指定している', () => {
        vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(lines.map(line => new DOMRect(0, 0, line, 16)) as unknown as DOMRectList)
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width)
        return captureSlide('<h2>売上</h2>', `h2 { position: relative } h2::before { ${decoration}; content: "05" }`)
      })
      await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
      thenStepSync('装飾の文字の要素の white-space が、期待する値になっている', () => {
        expect(slideOf().querySelector<HTMLElement>(':scope h2 > div:last-child > div')?.style.whiteSpace).toBe(expected)
      })
    })

    it('番号のあるリストの項目に装飾があると、リストを変更せず、装飾をリストの外に配置する', async () => {
      await explains('番号のあるリストの中の装飾を、`convertSlide` が置き換えるテストです。リストの中に画像があると dom-to-pptx が番号を変換しないので、画像をリストの外に配置し、リストの要素は変更しないことを確認します。')
      const slideOf = givenStepSync('番号のあるリストの項目の語に、画像を背景に指定した装飾がある', () => captureSlide(
        '<ol><li>番号の<span>語</span></li><li>次の項目</li></ol>',
        `li { list-style-type: decimal } span { position: relative } span::after { ${decoration} }`,
      ))
      await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
      thenStepSync('リストの中に画像が無く、リストの外に画像が 1 つある', () => {
        expect([...slideOf().querySelectorAll(':scope li')].map(item => item.textContent)).toStrictEqual(['番号の語', '次の項目'])
        expect(slideOf().querySelectorAll(':scope li :is(div, img)')).toHaveLength(0)
        expect(slideOf().querySelectorAll(':scope > div > img')).toHaveLength(1)
      })
    })

    it('要素の追加で CSS の適用先が変わっても、文字の色と大きさを変更しない', async () => {
      await explains('装飾を要素に置き換えると、`>`・`:first-child`・`div` を指定した CSS の適用先が変わる場合のテストです。`convertSlide` が文字の色と大きさを、置き換える前の値に固定することを確認します。')
      const slideOf = givenStepSync('子や先頭の要素を指定した CSS と、画像を背景に指定した装飾がある', () => captureSlide(
        '<section><p>赤い段落</p></section><h2>見出しの<b>青い語</b></h2>',
        `section, h2 { position: relative } section::before, h2::before { ${decoration} }
        section > p:first-child { color: rgb(255, 0, 0); font-size: 30px } h2 > b { color: rgb(0, 0, 255); font-size: 20px } h2 div { font-size: 90px }`,
      ))
      await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
      thenStepSync('段落と語の色と大きさが、置き換える前の値になっている', () => {
        const styles = ['p', 'b'].map((selector) => {
          const element = slideOf().querySelector(selector)
          if (element === null) throw new Error(`${selector} がありません`)
          const { color, fontSize } = getComputedStyle(element)
          return { color, fontSize }
        })
        expect(styles).toStrictEqual([{ color: 'rgb(255, 0, 0)', fontSize: '30px' }, { color: 'rgb(0, 0, 255)', fontSize: '20px' }])
      })
    })

    it.for([
      { name: '文の途中の語', html: '<p>売上は<span class="trend w-1/2">前年</span>を上回った</p>', css: 'span::before', selector: String.raw`span.trend.w-1\/2::before`, text: '前年' },
      { name: '番号のあるリストの項目', html: '<ol><li>売上</li></ol>', css: 'li { list-style-type: decimal } li::before', selector: 'li::before', text: '売上' },
    ])('$name の、文字と同じ行に並ぶ装飾は置き換えず、背景の画像を無効にして、セレクタと理由を返す', async ({ html, css, selector, text }) => {
      await explains('dom-to-pptx が PPTX に表示できない装飾のテストです。装飾が文字と同じ行に並ぶ場合は要素を追加せず、文を 1 つの段落のまま維持することを確認します。背景の画像を無効にし、`elementErrors` に装飾のセレクタと理由を返すことも確認します。')
      const slideOf = givenStepSync('グラデーションと画像を重ねた装飾が、文字と同じ行に並んでいる', () => captureSlide(html, `${css} { content: ""; display: inline-block; background-image: linear-gradient(red, blue), url("${photo}") }`))
      const result = await whenStep('スライドを変換する', async () => await convertSlide(new FakePage().asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
      thenStepSync('要素が追加されず、背景の画像が無効になり、装飾のセレクタと理由が返る', () => {
        const host = slideOf().querySelector(selector.replace('::before', ''))
        expect(slideOf().querySelectorAll('div, img')).toHaveLength(0)
        expect(host === null ? undefined : getComputedStyle(host, '::before').backgroundImage).toBe('none')
        expect(result.elementErrors).toStrictEqual([{ selector, message: expect.stringContaining(`on the same line as text; give it position: absolute, or use an img element outside the text (element text: "${text}")`) }])
      })
    })
  })

  it('letter-spacing の項目が 5 件を超える場合は、詳細を debug ログに出力する', async () => {
    await explains('`letter-spacing` を持つ要素が 7 件ある場合のテストです。`letter-spacing details` を含むメッセージが `debug` ログに出力されることを確認します。')
    const { page, logger } = givenStepSync('letter-spacing を持つ 7 つの段落がある', () => {
      const items = Array.from({ length: 7 }, (_, i) => `<p style="letter-spacing: 1.0px;" id="t${i.toString()}">t${i.toString()}</p>`).join('')
      document.body.innerHTML = `<div class="slidev-page" style="display:block">${items}</div>`
      return { page: new FakePage(), logger: makeLogger() }
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 200, 'slide-', outDir, logger, defaultExportToPptxOptions))
    thenStepSync('letter-spacing が 5 件以上収集され、debug ログに詳細が出ている', () => {
      expect(Object.keys(result.letterSpacingMap).length).toBeGreaterThanOrEqual(5)
      expect(logger.debug).toHaveBeenCalledWith(expect.stringContaining('letter-spacing details'))
    })
  })

  // #1070: 上流 dom-to-pptx の `parseAnimation`（css-parser.js）の名前解決のうち 1・2・4 を写したもの。
  // 3（computed `animation-name`）は装飾 CSS animation が混入するので外している。既知名は ENTRANCE_NAMES 17 件と EXIT_NAMES 16 件。
  it.each([
    [
      'data-pptx-animation 属性',
      '<div data-pptx-animation="zoom-in">x</div>',
      true,
    ],
    [
      'data-pptx-animation-type 属性',
      '<div data-pptx-animation-type="fly-in">x</div>',
      true,
    ],
    [
      'カスタムプロパティ --pptx-animation-name',
      '<div style="--pptx-animation-name: fade-in">x</div>',
      true,
    ],
    [
      'カスタムプロパティ --pptx-animation',
      '<div style="--pptx-animation: fade-in 600ms">x</div>',
      true,
    ],
    [
      '属性が none（ライブラリ側も未指定として扱う）',
      '<div data-pptx-animation="None">x</div>',
      false,
    ],
    [
      '属性が空文字',
      '<div data-pptx-animation="   ">x</div>',
      false,
    ],
    [
      'カスタムプロパティが none',
      '<div style="--pptx-animation-name: none">x</div>',
      false,
    ],
    [
      '名前クラス単独（上流 ENTRANCE_NAMES に載る名前）',
      '<div class="fade-in">x</div>',
      true,
    ],
    [
      '名前クラス単独（上流 EXIT_NAMES に載る名前）',
      '<div class="fly-out-left">x</div>',
      true,
    ],
    [
      '既知名に無いクラス単独（テーマの装飾クラスはここに該当する）',
      '<div class="section-accent-line">x</div>',
      false,
    ],
    [
      'animate-trigger-with 単独（尺・発火順のユーティリティは単独マーカーにしない）',
      '<div class="animate-trigger-with">x</div>',
      false,
    ],
    [
      // 描画されない要素でも走査対象。明示ありへ倒れるだけで、誤って除去する側には振れない。
      'display:none の要素に付いたマーカー',
      '<div style="display:none" data-pptx-animation="zoom-in">x</div>',
      true,
    ],
    [
      'マーカー無し',
      '<div>x</div>',
      false,
    ],
  ])('$0 の場合は、明示的なアニメーション指定の有無が $2 になる', async (_name, markup, expected) => {
    await explains(`\`slidev-page\` に「${_name}」の要素がある場合のテストです。\`convertSlide\` の結果の \`hasExplicitAnimation\` が \`${expected.toString()}\` になることを確認します。`)
    const page = givenStepSync('マーカーを持つ要素入りのスライドがある', () => {
      document.body.innerHTML = `<div class="slidev-page" style="display:block">${markup}</div>`
      return new FakePage()
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 600, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('明示的なアニメーション指定の有無が期待結果と一致している', () => {
      expect(result.hasExplicitAnimation).toBe(expected)
    })
  })

  it('スライドのルート要素自身にアニメーションの指定がある場合も、明示指定として検出する', async () => {
    await explains('アニメーションの指定（`data-pptx-animation`）をスライドのルート要素自身に付けた場合のテストです。子要素に指定がなくても、`hasExplicitAnimation` が `true` になることを確認します。')
    // 走査対象はスライド自身 + 子孫。マーカーを子要素にしか置かないケースだけでは
    // 走査の先頭（スライド自身）を落とす退行を捕らえられない。
    const page = givenStepSync('ルート要素自身にマーカーのあるスライドがある', () => {
      document.body.innerHTML = '<div class="slidev-page" style="display:block" data-pptx-animation="zoom-in"><span>x</span></div>'
      return new FakePage()
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 602, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('ルート要素のマーカーから、明示的なアニメーション指定ありと判定している', () => {
      expect(result.hasExplicitAnimation).toBe(true)
    })
  })

  it('スライドの外側の要素にカスタムプロパティを指定した場合も、継承して明示指定として検出する', async () => {
    await explains('スライドの外側の祖先要素に `--pptx-animation-name` を指定した場合のテストです。カスタムプロパティが継承されるため、`hasExplicitAnimation` が `true` になることを確認します。')
    // カスタムプロパティは継承するため、スライドの外側で宣言しても getComputedStyle から
    // 読める。上流 dom-to-pptx も同じ値を見て効果を付けるので、明示ありは意図した結果。
    const page = givenStepSync('祖先要素にカスタムプロパティを持つスライドがある', () => {
      document.body.innerHTML = `
      <div style="--pptx-animation-name: fade-in">
        <div class="slidev-page" style="display:block"><span>x</span></div>
      </div>
    `
      return new FakePage()
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 603, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('継承したカスタムプロパティから、明示的なアニメーション指定ありと判定している', () => {
      expect(result.hasExplicitAnimation).toBe(true)
    })
  })

  it('アニメーションの明示指定と装飾が混在するスライドは、明示指定ありと判定する', async () => {
    await explains('明示的なアニメーションの指定と、装飾用のクラスだけの要素が同じスライドにある場合のテストです。`hasExplicitAnimation` が `true` になることを確認します。')
    // 粒度はスライド単位。混在時は p:timing をまるごと残すため、装飾分の効果も残る。
    const page = givenStepSync('明示指定と装飾の要素を混在させたスライドがある', () => {
      document.body.innerHTML = `
      <div class="slidev-page" style="display:block">
        <div class="section-accent-line">装飾のみ</div>
        <div data-pptx-animation="fly-in">明示</div>
      </div>
    `
      return new FakePage()
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 601, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions))
    thenStepSync('指定が混在していても、明示的なアニメーション指定ありと判定している', () => {
      expect(result.hasExplicitAnimation).toBe(true)
    })
  })

  it('表示中のスライドが存在しない場合は、例外が発生する', async () => {
    await explains('すべてのスライドが `display:none` の場合のテストです。`no visible slide found` を含むメッセージの例外が発生することを確認します。')
    const page = givenStepSync('表示されないスライドだけがある', () => {
      document.body.innerHTML = '<div class="slidev-page" style="display:none"><span></span></div>'
      return new FakePage()
    })
    const error = await whenStep('スライドを変換する', async () => await rejectionOf(convertSlide(page.asPage(), 1, 'slide-', outDir, makeLogger(), defaultExportToPptxOptions)))
    thenStepSync('表示中のスライドが無いことを示す例外が発生している', () => {
      expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining('no visible slide found') }))
    })
  })

  it('リンクが存在しない場合は、hrefMap が空になり、href-map のログを出力しない', async () => {
    await explains('リンクを含まないスライドを変換する場合のテストです。`hrefMap` が空になり、`href-map:` を含む `verbose` ログが出力されないことを確認します。')
    const { page, logger } = givenStepSync('リンクの無いスライドがある', () => {
      document.body.innerHTML = '<div class="slidev-page" style="display:block"><span>no link</span></div>'
      return { page: new FakePage(), logger: makeLogger() }
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 300, 'slide-', outDir, logger, defaultExportToPptxOptions))
    thenStepSync('hrefMap が空で、href-map のログが出ていない', () => {
      expect(Object.keys(result.hrefMap)).toHaveLength(0)
      const verboseMessages = logger.verbose.mock.calls.map(c => c[0] as string)
      expect(verboseMessages.some(m => m.includes('href-map:'))).toBe(false)
    })
  })

  it('リンクと letter-spacing のどちらも存在しない場合は、2 つのマップが空になる', async () => {
    await explains('リンクと `letter-spacing` のどちらも含まないスライドを変換する場合のテストです。`letterSpacingMap` と `hrefMap` の両方が空になることを確認します。')
    const { page, logger } = givenStepSync('リンクと letter-spacing を含まないスライドがある', () => {
      document.body.innerHTML = '<div class="slidev-page" style="display:block"><span>plain</span></div>'
      return { page: new FakePage(), logger: makeLogger() }
    })
    const result = await whenStep('スライドを変換する', async () => await convertSlide(page.asPage(), 400, 'slide-', outDir, logger, defaultExportToPptxOptions))
    thenStepSync('letterSpacingMap と hrefMap がどちらも空になっている', () => {
      expect(Object.keys(result.letterSpacingMap)).toHaveLength(0)
      expect(Object.keys(result.hrefMap)).toHaveLength(0)
    })
  })
})
