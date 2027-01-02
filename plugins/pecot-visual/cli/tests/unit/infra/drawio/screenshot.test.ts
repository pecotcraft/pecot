/**
@module-tag component-integration
*/
// capturePng（viewer で描いて撮る方式）と exportViaEmbed（embed API を使う方式）の pin test。playwright launch を mock し、呼び出しの形と順序だけを見る。

/* eslint-disable security/detect-non-literal-fs-filename -- 自リポ test fixture / 既知 tmp パス */
import { existsSync, readFileSync } from 'node:fs'
import { crc32 } from 'node:zlib'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { rejectionOf } from '../../../_helpers/rejection.js'
import { explains } from '../../../_helpers/explains.js'
import { testFeature } from '../../../_helpers/test-feature.js'
import { givenStep, thenStep, thenStepSync, whenStep } from '../../../_helpers/step.js'

testFeature('PV-MCP-DRAWIO_EXPORT')

const SCREENSHOT_SRC = path.resolve(
  import.meta.dirname,
  '..', '..', '..', '..', 'src', 'infra', 'drawio', 'screenshot.ts',
)

// 起動した headless Chromium が CDP の Browser.getVersion で名乗る User-Agent の例
const HEADLESS_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.7339.16 Safari/537.36'

// Playwright page の最小 mock。
// handshake を install する evaluate の後に export 応答が届くため、__pecotvOnExport の解決も evaluate 時点で行う。
function mockPlaywright(dataUri?: string) {
  const exposeFunction = vi.fn<(name: string, function_: (data: string) => void) => Promise<void>>(
    () => Promise.resolve(),
  )
  const setContent = vi.fn<(html: string) => Promise<void>>(() => Promise.resolve())
  const route = vi.fn<(isTarget: (url: Readonly<URL>) => boolean, answer: (route: unknown) => Promise<void>) => Promise<void>>(() => Promise.resolve())
  const evaluate = vi.fn<(function_: unknown, argument: unknown) => Promise<void>>(() => {
    // dataUri が undefined のときは export 応答が届かない（embed が応答しない）状況を作る。
    if (dataUri !== undefined) {
      const exposed = exposeFunction.mock.calls.find(([name]) => name === '__pecotvOnExport')
      exposed?.[1](dataUri)
    }
    return Promise.resolve()
  })
  const newPage = vi.fn(() => Promise.resolve({
    setViewportSize: vi.fn(() => Promise.resolve()),
    exposeFunction,
    setContent,
    evaluate,
    context: () => ({ route }),
  }))
  const detach = vi.fn(() => Promise.resolve())
  const newBrowserCDPSession = vi.fn(() => Promise.resolve({
    send: vi.fn(() => Promise.resolve({ userAgent: HEADLESS_UA })),
    detach,
  }))
  const launch = vi.fn(() => Promise.resolve({ newPage, newBrowserCDPSession, close: vi.fn(() => Promise.resolve()) }))
  return { launch, evaluate, newPage, detach, exposeFunction, setContent, route }
}

// 返らない Promise
function hang(): Promise<void> {
  return new Promise<void>(() => { /* 返らない */ })
}

// setContent / evaluate が返らないまま時間切れになる状況。dataUriPromise に handler が無いと、
// 時間切れの reject が unhandled rejection になりプロセスが落ちる (F-09)。
function mockHangingStage(stage: 'setContent' | 'evaluate') {
  const base = mockPlaywright()
  const newPage = vi.fn(() => Promise.resolve({
    setViewportSize: vi.fn(() => Promise.resolve()),
    exposeFunction: base.exposeFunction,
    setContent: stage === 'setContent' ? hang : base.setContent,
    evaluate: stage === 'evaluate' ? hang : base.evaluate,
    context: () => ({ route: base.route }),
  }))
  const launch = vi.fn(() => Promise.resolve({
    newPage,
    newBrowserCDPSession: vi.fn(() => Promise.resolve({
      send: vi.fn(() => Promise.resolve({ userAgent: HEADLESS_UA })),
      detach: vi.fn(() => Promise.resolve()),
    })),
    close: vi.fn(() => Promise.resolve()),
  }))
  return { launch }
}

// signature + IHDR(1x1) + IEND だけの最小 PNG
function tinyPng(): Buffer {
  const chunk = (type: string, data: Readonly<Buffer>): Buffer => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const typed = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(typed))
    return Buffer.concat([length, typed, crc])
  }
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IEND', Buffer.alloc(0))])
}

// preloadFonts に渡した引数から、読み込みを指定した書体を太さごとに取り出す
function requestedFonts(argument: unknown): readonly string[] {
  const family = z.object({ specifiers: z.array(z.string()) })
  return z.object({ families: z.array(family) }).parse(argument).families.flatMap(({ specifiers }) => specifiers)
}

// capturePng を viewer の mock で通し、ページの HTML と preload の書体を返す
async function captureWithFonts(fonts: readonly string[], unavailable: readonly string[] = []): Promise<{ readonly html: string, readonly preloaded: readonly string[], readonly returned: readonly string[] }> {
  let html = ''
  let preloaded: readonly string[] = []
  const setContent = vi.fn<(content: string) => Promise<void>>((content) => {
    html = content
    return Promise.resolve()
  })
  const evaluate = vi.fn<(function_: Readonly<{ name: string }>, argument?: unknown) => Promise<unknown>>((function_, argument) => {
    if (function_.name !== 'preloadFonts') return Promise.resolve()
    preloaded = requestedFonts(argument)
    return Promise.resolve(unavailable)
  })
  const diagram = { waitFor: vi.fn(() => Promise.resolve()), screenshot: vi.fn(() => Promise.resolve(tinyPng())) }
  const page = { setContent, evaluate, addScriptTag: vi.fn(() => Promise.resolve()), locator: vi.fn(() => ({ first: () => diagram })) }
  const launch = vi.fn(() => Promise.resolve({ newPage: vi.fn(() => Promise.resolve(page)), close: vi.fn(() => Promise.resolve()) }))
  vi.doMock('playwright', () => ({ chromium: { launch } }))
  const { capturePng } = await import('../../../../src/infra/drawio/screenshot.js')
  const returned = await capturePng('<mxfile/>', path.join(tmpdir(), `pecotv-screenshot-fonts-${String(process.pid)}.png`), fonts)
  return { html, preloaded, returned }
}

describe('capturePng / exportViaEmbed', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllEnvs()
  })

  it('PECOTV_FORCE_PNG_FAIL に 1 を指定すると、Playwright を起動する前に失敗する', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。`PECOTV_FORCE_PNG_FAIL=1` を指定した場合に、`forced XMLPNG failure` を含む例外が発生することを確認します。')
    const capturePng = await givenStep('PNG の強制失敗を指定した、capturePng の読み込み', async () => {
      vi.stubEnv('PECOTV_FORCE_PNG_FAIL', '1')
      const { capturePng } = await import('../../../../src/infra/drawio/screenshot.js')
      return capturePng
    })

    const error = await whenStep('capturePng を呼ぶ', () => rejectionOf(capturePng('<root/>', '/tmp/x.png', ['Test Sans'])))

    await thenStep('Playwright の起動前に、強制失敗の例外が発生する', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringMatching(/forced XMLPNG failure/))
    })
  })

  it('書き出しに失敗した場合は、出力ディレクトリを作成しない', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。`PECOTV_FORCE_PNG_FAIL=1` を指定して失敗させた場合に、出力先のディレクトリが作成されないことを確認します。')
    const { capturePng, outputDirectory } = await givenStep('強制失敗を指定した capturePng と、まだ無い出力先', async () => {
      vi.stubEnv('PECOTV_FORCE_PNG_FAIL', '1')
      const { capturePng } = await import('../../../../src/infra/drawio/screenshot.js')
      const outputDirectory = path.join(tmpdir(), `pecotv-capture-fail-${String(process.pid)}`)
      return { capturePng, outputDirectory }
    })

    const error = await whenStep('出力先を指定して capturePng を呼ぶ', () => rejectionOf(capturePng('<root/>', path.join(outputDirectory, 'x.png'), ['Test Sans'])))

    await thenStep('例外が発生し、出力ディレクトリは作られない', () => {
      expect(error).toBeInstanceOf(Error)
      expect(existsSync(outputDirectory)).toBe(false)
    })
  })

  it('PECOTV_FORCE_SVG_FAIL に 1 を指定すると、SVG の書き出しだけを失敗させ、PNG の書き出しには影響しない', async () => {
    await explains('embed API で図を書き出す `exportViaEmbed` のテストです。`PECOTV_FORCE_SVG_FAIL=1` の場合に、`svg` 形式は `forced SVG failure` で失敗し、`xmlpng` 形式は影響を受けないことを確認します。')
    const exportViaEmbed = await givenStep('SVG の強制失敗の指定と、起動に失敗する Playwright のテストダブル', async () => {
      vi.stubEnv('PECOTV_FORCE_SVG_FAIL', '1')
      vi.doMock('playwright', () => ({
        chromium: { launch: () => Promise.reject(new Error('launch-attempted')) },
      }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      return exportViaEmbed
    })

    const errors = await whenStep('svg 形式と xmlpng 形式で書き出す', async () => ({
      svg: await rejectionOf(exportViaEmbed('<root/>', { format: 'svg' })),
      // PNG (xmlpng) 側は同じ env で止まらず、Playwright 起動まで進む
      xmlpng: await rejectionOf(exportViaEmbed('<root/>', { format: 'xmlpng' })),
    }))

    await thenStep('SVG だけが強制失敗し、PNG は起動まで進む', () => {
      expect(errors.svg).toHaveProperty('message', expect.stringMatching(/forced SVG failure/))
      expect(errors.xmlpng).toHaveProperty('message', expect.stringMatching(/launch-attempted/))
    })
  })

  it('宣言とは別の書体を渡すと、その書体だけを読み込み、Inter と Noto Sans JP は読み込まない', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。書体に `Caveat` を渡した場合に、ページの HTML が `Caveat` の 4 つの太さを読み込む指定を含み、`Inter` と `Noto` を含まないことを確認します。')
    const fonts = await givenStep('宣言とは別の書体 Caveat', () => ['Caveat'])

    const { html, preloaded } = await whenStep('その書体で viewer のページを描く', () => captureWithFonts(fonts))

    thenStepSync('Caveat だけを読み込み、Inter と Noto Sans JP は読み込まない', () => {
      expect(html).toContain('family=Caveat:wght@400;500;600;700')
      expect(html).not.toContain('Inter')
      expect(html).not.toContain('Noto')
      expect(preloaded).toEqual(['400 16px "Caveat"', '500 16px "Caveat"', '600 16px "Caveat"', '700 16px "Caveat"'])
    })
  })

  it('ページの中で読み込めなかった書体があると、その名前を返す', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。`Caveat` と `Test Sans` のうち `Test Sans` を読み込めなかった場合に、PNG を作成したうえで、戻り値が `Test Sans` だけになることを確認します。')
    const fonts = await givenStep('Caveat と Test Sans の書体', () => ['Caveat', 'Test Sans'])

    const { returned } = await whenStep('Test Sans を読み込めないページで描画する', () => captureWithFonts(fonts, ['Test Sans']))

    thenStepSync('Test Sans だけを返す', () => {
      expect(returned).toEqual(['Test Sans'])
    })
  })

  it('書体が総称の `sans-serif` だけの場合は、@import を作らず、事前に読み込む書体も空にする', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。書体に `sans-serif` だけを渡した場合に、ページの HTML が `@import` と `fonts.googleapis.com` を含まず、事前に読み込む書体が空になることを確認します。')
    const fonts = await givenStep('総称の書体 sans-serif だけの書体', () => ['sans-serif'])

    const { html, preloaded } = await whenStep('その書体で viewer のページを描く', () => captureWithFonts(fonts))

    thenStepSync('@import が無く、事前に読み込む書体が空になる', () => {
      expect(html).not.toContain('@import')
      expect(html).not.toContain('fonts.googleapis.com')
      expect(preloaded).toEqual([])
    })
  })

  it('書体名にアポストロフィがあっても、URL にはエンコードして出力し、@import の引用符を壊さない', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。書体名に `O\'Neil` を渡した場合に、URL では `O%27Neil` にエンコードし、`@import` の引用符を壊さないことを確認します。')
    const fonts = await givenStep('アポストロフィのある書体名 O\'Neil', () => ['O\'Neil'])

    const { html } = await whenStep('その書体で viewer のページを描く', () => captureWithFonts(fonts))

    thenStepSync('URL にエンコードして出力し、@import の引用符を壊さない', () => {
      expect(html).toContain('family=O%27Neil')
      expect(html).toContain('@import url(\'https://fonts.googleapis.com/css2?family=O%27Neil')
    })
  })

  it('viewer で図を描き、渡した書体を読み込んでから撮影し、PNG に XML を埋め込む', async () => {
    await explains('draw.io の図を PNG にする `capturePng` のテストです。書体に `Test Sans` と `Test Sans JP` を渡した場合に、その 2 つだけを読み込み、出力した PNG に XML が `mxfile` として埋め込まれることを確認します。図の 1px を画像の 2px で描くことも確認します。')
    const run = await givenStep('呼び出しの順を記録する viewer のテストダブルと、Test Sans・Test Sans JP の書体', async () => {
      const callOrder: string[] = []
      let html = ''
      const setContent = vi.fn<(content: string) => Promise<void>>((content) => {
        callOrder.push('setContent')
        html = content
        return Promise.resolve()
      })
      let preloaded: readonly string[] = []
      const evaluate = vi.fn<(function_: Readonly<{ name: string }>, argument?: unknown) => Promise<void>>((function_, argument) => {
        callOrder.push(`evaluate:${function_.name}`)
        if (function_.name === 'preloadFonts') preloaded = requestedFonts(argument)
        return Promise.resolve()
      })
      const addScriptTag = vi.fn<(options: Readonly<{ url: string }>) => Promise<void>>(() => {
        callOrder.push('addScriptTag')
        return Promise.resolve()
      })
      const screenshot = vi.fn(() => {
        callOrder.push('screenshot')
        return Promise.resolve(tinyPng())
      })
      const diagram = { waitFor: vi.fn(() => Promise.resolve()), screenshot }
      const locator = vi.fn(() => ({ first: () => diagram }))
      const close = vi.fn<() => Promise<void>>(() => Promise.resolve())
      const newPage = vi.fn(() => Promise.resolve({ setContent, evaluate, addScriptTag, locator }))
      const launch = vi.fn(() => Promise.resolve({ newPage, close }))
      vi.doMock('playwright', () => ({ chromium: { launch } }))

      const { capturePng } = await import('../../../../src/infra/drawio/screenshot.js')
      const outPath = path.join(tmpdir(), `pecotv-screenshot-viewer-${String(process.pid)}.png`)
      return {
        capturePng,
        outPath,
        callOrder,
        newPage,
        addScriptTag,
        close,
        page: () => ({ html, preloaded }),
      }
    })

    await whenStep('書体を渡して capturePng を呼ぶ', () => run.capturePng('<mxfile/>', run.outPath, ['Test Sans', 'Test Sans JP']))

    thenStepSync('読み込む書体・呼び出しの順・埋め込んだ XML が、渡した書体と描画の手順を示す', () => {
      const { html, preloaded } = run.page()
      // 渡した書体の Web フォントをページに読み込む
      expect(html).toContain('fonts.googleapis.com')
      expect(html).toContain('family=Test+Sans:wght@400;500;600;700&family=Test+Sans+JP:wght@400;500;600;700')
      expect(html).not.toContain('Inter')
      expect(html).not.toContain('Noto')
      // 描く前に読み込みを済ませる書体も、渡した 2 書体だけ
      expect(preloaded).toHaveLength(8)
      expect(preloaded.every(font => font.endsWith('"Test Sans"') || font.endsWith('"Test Sans JP"'))).toBe(true)
      expect(run.addScriptTag).toHaveBeenCalledWith({ url: 'https://viewer.diagrams.net/js/viewer-static.min.js' })
      // 小さい文字がぼやけないよう、図の 1px を画像の 2px で描く
      expect(run.newPage).toHaveBeenCalledWith(expect.objectContaining({ deviceScaleFactor: 2 }))
      // 書体の読み込み → viewer の設定 → viewer の読み込み → 描画 → 画像の読み込み → 撮影 の順
      expect(run.callOrder).toEqual([
        'setContent', 'evaluate:preloadFonts', 'evaluate:mountViewerConfig', 'addScriptTag',
        'evaluate:processViewerElements', 'evaluate:waitFontsReady', 'evaluate:waitImagesReady', 'screenshot',
      ])
      expect(run.close).toHaveBeenCalledTimes(1)

      // IHDR の直後に tEXt `mxfile` が入り、値は encodeURIComponent した XML、CRC が合う
      const written = readFileSync(run.outPath)
      const chunkStart = 8 + 25
      const length = written.readUInt32BE(chunkStart)
      const body = written.subarray(chunkStart + 4, chunkStart + 8 + length)
      expect(body.toString('latin1')).toBe(`tEXtmxfile\0${encodeURIComponent('<mxfile/>')}`)
      expect(written.readUInt32BE(chunkStart + 8 + length)).toBe(crc32(body))
    })
  })

  it('図形の画像の読み込み先を、viewer のスクリプトを読み込む前に viewer.diagrams.net にする', async () => {
    await explains('Azure などの画像の図形を PNG に描く `capturePng` のテストです。viewer のスクリプトを読み込む時点で、画像の読み込み先が `viewer.diagrams.net` に設定されていることを確認します。')
    const run = await givenStep('ページの中の処理をテストの中で実行する viewer のテストダブル', async () => {
      vi.stubGlobal('document', { querySelector: () => ({ dataset: {} }) })
      const baseUrls: unknown[] = []
      const evaluate = vi.fn<(function_: (argument: unknown) => unknown, argument?: unknown) => Promise<void>>((function_, argument) => {
        if (function_.name === 'mountViewerConfig') function_(argument)
        return Promise.resolve()
      })
      const addScriptTag = vi.fn(() => {
        baseUrls.push(Reflect.get(globalThis, 'DRAWIO_BASE_URL'))
        return Promise.resolve()
      })
      const diagram = { waitFor: vi.fn(() => Promise.resolve()), screenshot: vi.fn(() => Promise.resolve(tinyPng())) }
      const page = { setContent: vi.fn(() => Promise.resolve()), evaluate, addScriptTag, locator: vi.fn(() => ({ first: () => diagram })) }
      const launch = vi.fn(() => Promise.resolve({ newPage: vi.fn(() => Promise.resolve(page)), close: vi.fn(() => Promise.resolve()) }))
      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { capturePng } = await import('../../../../src/infra/drawio/screenshot.js')
      return { capturePng, baseUrls }
    })

    await whenStep('capturePng を呼ぶ', () => run.capturePng('<mxfile/>', path.join(tmpdir(), `pecotv-screenshot-base-${String(process.pid)}.png`), []))

    thenStepSync('スクリプトを読み込む時点の読み込み先が viewer.diagrams.net になっている', () => {
      expect(run.baseUrls).toEqual(['https://viewer.diagrams.net'])
    })
    vi.unstubAllGlobals()
    Reflect.deleteProperty(globalThis, 'DRAWIO_BASE_URL')
  })

  it('ページを開くときは、User-Agent の HeadlessChrome だけを Chrome に置き換え、バージョンの数字は起動した Chromium のものを使う', async () => {
    await explains('embed API で図を書き出す `exportViaEmbed` のテストです。User-Agent が `HeadlessChrome/140.0.7339.16` の場合に、ページを `Chrome/140.0.7339.16` で開くことを確認します。')
    const { newPage, detach, exportViaEmbed } = await givenStep('HeadlessChrome/140.0.7339.16 を名乗る Chromium のテストダブル', async () => {
      const { launch, newPage, detach } = mockPlaywright('data:image/png;base64,aGVsbG8=')

      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      return { newPage, detach, exportViaEmbed }
    })

    await whenStep('xmlpng で書き出す', () => exportViaEmbed('<root/>', { format: 'xmlpng' }))

    thenStepSync('ページを Chrome/140.0.7339.16 の User-Agent で開き、CDP を切り離す', () => {
      expect(newPage).toHaveBeenCalledWith({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.7339.16 Safari/537.36',
      })
      expect(detach).toHaveBeenCalledTimes(1)
    })
  })

  it('形式に svg を指定すると、svg を書き出す指示を送り、デコードした SVG の文字列を返す', async () => {
    await explains('embed API で図を書き出す `exportViaEmbed` のテストです。`format: \'svg\'` を指定した場合に、ページに渡す指示の `format` が `svg` になり、受け取った data URI をデコードした `<svg/>` を返すことを確認します。')
    const { evaluate, exportViaEmbed } = await givenStep('SVG の data URI を返す Playwright のテストダブル', async () => {
      const { launch, evaluate } = mockPlaywright('data:image/svg+xml;base64,PHN2Zy8+')

      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      return { evaluate, exportViaEmbed }
    })

    const exported = await whenStep('svg を指定して書き出す', () => exportViaEmbed('<root/>', { format: 'svg' }))

    thenStepSync('書き出しの指示の形式が svg で、デコードした SVG を返す', () => {
      // eslint-disable-next-line no-restricted-syntax -- mock 引数を読み取って object 形を pin する narrowing
      const payload = evaluate.mock.calls[0]?.[1] as Readonly<{ format: string }>
      expect(payload.format).toBe('svg')
      expect(exported.toString('utf8')).toBe('<svg/>')
    })
  })

  it('iframe は src を付けずに載せ、embed の URL はイベントの待ち受けを設定した後で、ページの中で設定する', async () => {
    await explains('embed API で図を書き出す `exportViaEmbed` のテストです。ページの HTML が `src` のない `<iframe id="d">` を持ち、`embed.diagrams.net` を含まないことを確認します。')
    // embed.diagrams.net は init を再送しない。setContent で iframe の src を付けると、
    // page.evaluate が遅れた間に届いた init を取りこぼし、60 秒待って時間切れになる。
    const { evaluate, setContent, exportViaEmbed } = await givenStep('SVG の data URI を返す Playwright のテストダブル', async () => {
      const { launch, evaluate, setContent } = mockPlaywright('data:image/svg+xml;base64,PHN2Zy8+')

      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      return { evaluate, setContent, exportViaEmbed }
    })

    await whenStep('svg を指定して書き出す', () => exportViaEmbed('<root/>', { format: 'svg' }))

    thenStepSync('iframe に src が無く、embed の URL が引数で渡される', () => {
      const html = String(setContent.mock.calls[0]?.[0])
      expect(html).toContain('<iframe id="d"')
      expect(html).not.toContain('embed.diagrams.net')
      expect(html).not.toMatch(/<iframe[^>]*\ssrc=/)
      // eslint-disable-next-line no-restricted-syntax -- mock 引数を読み取って object 形を pin する narrowing
      const payload = evaluate.mock.calls[0]?.[1] as Readonly<{ embedUrl: string }>
      expect(payload.embedUrl).toBe('https://embed.diagrams.net/?embed=1&proto=json&stealth=1')
    })
  })

  it('installEmbedHandshake は、message の待ち受けを設定してから、iframe の src を設定する', async () => {
    await explains('embed の通信を設定する `installEmbedHandshake` のテストです。ページの中で実行される関数を取り出して実行した場合に、先に `message` の待ち受けを設定し、その後で iframe の `src` に embed の URL を設定することを確認します。')
    const { evaluate, exportViaEmbed } = await givenStep('SVG の data URI を返す Playwright のテストダブル', async () => {
      const { launch, evaluate } = mockPlaywright('data:image/svg+xml;base64,PHN2Zy8+')

      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      return { evaluate, exportViaEmbed }
    })

    const order = await whenStep('書き出して、page で実行された関数を、順序を記録する globalThis で実行する', async () => {
      await exportViaEmbed('<root/>', { format: 'svg' })
      // page 内で実行される関数を取り出し、順序を記録するだけの globalThis で実行する。
      // eslint-disable-next-line no-restricted-syntax -- mock 引数を読み取って関数を取り出す narrowing
      const install = evaluate.mock.calls[0]?.[0] as (payload: unknown) => void
      const payload = evaluate.mock.calls[0]?.[1]
      const order: string[] = []
      const iframe = {
        contentWindow: { postMessage: vi.fn() },
        set src(value: string) {
          order.push(`src=${value}`)
        },
      }
      vi.stubGlobal('document', { querySelector: () => iframe })
      vi.stubGlobal('addEventListener', () => {
        order.push('listener')
      })
      try {
        install(payload)
      }
      finally {
        vi.unstubAllGlobals()
      }
      return order
    })

    thenStepSync('待ち受けを設定した後で、iframe の src が設定される', () => {
      expect(order).toEqual(['listener', 'src=https://embed.diagrams.net/?embed=1&proto=json&stealth=1'])
    })
  })

  describe('installEmbedHandshake の message 処理', () => {
    interface Harness {
      readonly deliver: (message: unknown, source?: unknown) => void
      readonly postMessage: ReturnType<typeof vi.fn>
      readonly target: object
      readonly onExport: ReturnType<typeof vi.fn>
      readonly cleanup: () => void
    }

    // page 内で実行される installEmbedHandshake を取り出し、listener を捕まえられる globalThis で実行する。
    async function installHandshake(onProgress: (event: string) => void): Promise<Harness> {
      const { launch, evaluate } = mockPlaywright('data:image/svg+xml;base64,PHN2Zy8+')
      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      await exportViaEmbed('<root/>', { format: 'svg' })

      // eslint-disable-next-line no-restricted-syntax -- mock 引数を読み取って関数を取り出す narrowing
      const install = evaluate.mock.calls[0]?.[0] as (payload: unknown) => void
      const payload = evaluate.mock.calls[0]?.[1]
      const postMessage = vi.fn()
      const target = { postMessage }
      const onExport = vi.fn()
      let listener: ((event: unknown) => void) | undefined
      vi.stubGlobal('document', { querySelector: () => ({ contentWindow: target, src: '' }) })
      vi.stubGlobal('addEventListener', (_type: string, handler: (event: unknown) => void) => {
        listener = handler
      })
      vi.stubGlobal('__pecotvOnProgress', onProgress)
      vi.stubGlobal('__pecotvOnExport', onExport)
      install(payload)
      return {
        deliver: (message, source) => {
          listener?.({ data: JSON.stringify(message), source })
        },
        postMessage,
        target,
        onExport,
        cleanup: () => { vi.unstubAllGlobals() },
      }
    }

    it('進捗の通知が例外を発生させても、init には load を、load には export を送る', async () => {
      await explains('embed の通信を設定する `installEmbedHandshake` のテストです。進捗の通知が例外を発生させる場合に、`init` の後に `load`、`load` の後に `export` の指示を iframe へ送り、`export` の結果を受け取ることを確認します。')
      const harness = await givenStep('進捗の通知が例外を発生させる embed の通信の設定', () => installHandshake(() => {
        throw new Error('progress bridge down')
      }))

      await whenStep('init・load・export の message を iframe から届ける', () => {
        try {
          harness.deliver({ event: 'init' }, harness.target)
          harness.deliver({ event: 'load' }, harness.target)
          harness.deliver({ event: 'export', data: 'data:image/svg+xml;base64,PHN2Zy8+' }, harness.target)
        }
        finally {
          harness.cleanup()
        }
      })

      thenStepSync('init に load、load に export を送り、export の結果を受け取る', () => {
        expect(harness.postMessage.mock.calls.map(([sent]) => String(sent))).toEqual([
          JSON.stringify({ action: 'load', xml: '<root/>' }),
          JSON.stringify({ action: 'export', format: 'svg', scale: 1, border: 0 }),
        ])
        expect(harness.onExport).toHaveBeenCalledWith('data:image/svg+xml;base64,PHN2Zy8+')
      })
    })

    it('embed の iframe 以外から届いた message には、応答しない', async () => {
      await explains('embed の通信を設定する `installEmbedHandshake` のテストです。iframe とは別の送信元から `init`・`load`・`export` や、送信元のない message が届いた場合に、何も送らず、`export` の結果の受け取りと進捗の通知も行わないことを確認します。')
      const { progress, harness } = await givenStep('embed の通信の設定', async () => {
        const progress = vi.fn()
        const harness = await installHandshake(progress)
        return { progress, harness }
      })

      await whenStep('iframe とは別の送信元と、送信元のない message を届ける', () => {
        try {
          const stranger = { postMessage: vi.fn() }
          harness.deliver({ event: 'init' }, stranger)
          harness.deliver({ event: 'load' }, stranger)
          harness.deliver({ event: 'export', data: 'data:image/svg+xml;base64,PHN2Zy8+' }, stranger)
          harness.deliver({ event: 'init' })
        }
        finally {
          harness.cleanup()
        }
      })

      thenStepSync('何も送らず、export の結果の受け取りも進捗の通知も行わない', () => {
        expect(harness.postMessage).not.toHaveBeenCalled()
        expect(harness.onExport).not.toHaveBeenCalled()
        expect(progress).not.toHaveBeenCalled()
      })
    })
  })

  describe('時間切れの診断', () => {
    it.each<'setContent' | 'evaluate'>(['setContent', 'evaluate'])(
      '%s が終わらないまま時間切れになっても、診断情報を含むエラーが呼び出し側に届き、未処理の拒否（unhandled rejection）にならない',
      async (stage) => {
        await explains('embed API で図を書き出す `exportViaEmbed` の時間切れのテストです。どちらが終わらなくても、`embed protocol timeout (60s)` と `last event: none` を含むエラーが届き、unhandled rejection は発生しません。')
        const { exportViaEmbed, unhandled, onUnhandled } = await givenStep(`${stage} が終わらない Playwright のテストダブルと、タイマーのテストダブル`, async () => {
          const unhandled: unknown[] = []
          const onUnhandled = (reason: unknown): void => {
            unhandled.push(reason)
          }
          process.on('unhandledRejection', onUnhandled)
          vi.useFakeTimers()
          const { launch } = mockHangingStage(stage)
          vi.doMock('playwright', () => ({ chromium: { launch } }))
          const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
          return { exportViaEmbed, unhandled, onUnhandled }
        })

        const { message } = await whenStep('60 秒進めて時間切れにする', async () => {
          try {
            const outcome = rejectionOf(exportViaEmbed('<root/>', { format: 'svg' }))
            await vi.advanceTimersByTimeAsync(60_000)
            const message = String(await outcome)
            vi.useRealTimers()
            await new Promise<void>((resolve) => {
              setImmediate(resolve)
            })
            return { message }
          }
          finally {
            vi.useRealTimers()
            process.off('unhandledRejection', onUnhandled)
          }
        })

        thenStepSync('診断情報を含むエラーが届き、unhandled rejection は発生しない', () => {
          expect(message).toMatch(/embed protocol timeout \(60s\)/)
          expect(message).toMatch(/last event: none/)
          // 未完了の段には単位の「s」を付けない
          expect(message).not.toMatch(/not dones/)
          expect(message).toContain(stage === 'setContent' ? 'setContent not done' : 'handshake not done')
          expect(unhandled).toEqual([])
        })
      },
    )

    it('完了した段階には経過した秒数を、完了していない段階には「未完了」だけを書く', async () => {
      await explains('embed API で図を書き出す `exportViaEmbed` のテストです。`evaluate` が終わらないまま時間切れになった場合のエラーメッセージで、`setContent` は経過した秒数、`handshake` は `not done` だけが書かれることを確認します。')
      const exportViaEmbed = await givenStep('evaluate が終わらない Playwright のテストダブルと、タイマーのテストダブル', async () => {
        vi.useFakeTimers()
        const { launch } = mockHangingStage('evaluate')
        vi.doMock('playwright', () => ({ chromium: { launch } }))
        const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
        return exportViaEmbed
      })

      const message = await whenStep('60 秒進めて時間切れにする', async () => {
        try {
          const outcome = rejectionOf(exportViaEmbed('<root/>', { format: 'svg' }))
          await vi.advanceTimersByTimeAsync(60_000)
          return String(await outcome)
        }
        finally {
          vi.useRealTimers()
        }
      })

      thenStepSync('setContent は経過した秒数、handshake は not done だけが書かれる', () => {
        expect(message).toMatch(/setContent done \d+\.\ds \/ handshake not done \//)
      })
    })

    it('時間切れのエラーには、最後に受け取った embed のイベントと、各段階の経過を含める', async () => {
      await explains('embed API で図を書き出す `exportViaEmbed` のテストです。`init` と `load` の進捗を受け取った後で時間切れとなった場合は、エラーメッセージが `last event: load` を含むことを確認します。')
      const { exposeFunction, exportViaEmbed } = await givenStep('応答のない Playwright のテストダブルと、タイマーのテストダブル', async () => {
        vi.useFakeTimers()
        const { launch, exposeFunction } = mockPlaywright()
        vi.doMock('playwright', () => ({ chromium: { launch } }))
        const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
        return { exposeFunction, exportViaEmbed }
      })

      const message = await whenStep('init と load の進捗を受け取った後で、60 秒進めて時間切れにする', async () => {
        try {
          const pending = exportViaEmbed('<root/>', { format: 'svg' })
          const outcome = rejectionOf(pending)
          await vi.advanceTimersByTimeAsync(10)
          const progress = exposeFunction.mock.calls.find(([name]) => name === '__pecotvOnProgress')?.[1]
          progress?.('init')
          progress?.('load')
          await vi.advanceTimersByTimeAsync(60_000)
          return String(await outcome)
        }
        finally {
          vi.useRealTimers()
        }
      })

      thenStepSync('エラーが最後のイベント load を含む', () => {
        expect(message).toMatch(/embed protocol timeout \(60s\).*last event: load/s)
      })
    })

    it('イベントを 1 つも受け取らなかった場合は、最後のイベントを none と書く', async () => {
      await explains('embed API で図を書き出す `exportViaEmbed` のテストです。進捗を 1 つも受け取らず時間切れとなった場合に、`init` が届かなかったことを示す `last event: none` をエラーメッセージが含むことを確認します。')
      const exportViaEmbed = await givenStep('応答のない Playwright のテストダブルと、タイマーのテストダブル', async () => {
        vi.useFakeTimers()
        const { launch } = mockPlaywright()
        vi.doMock('playwright', () => ({ chromium: { launch } }))
        const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
        return exportViaEmbed
      })

      const message = await whenStep('進捗を受け取らないまま 60 秒進めて時間切れにする', async () => {
        try {
          const pending = exportViaEmbed('<root/>', { format: 'svg' })
          const outcome = rejectionOf(pending)
          await vi.advanceTimersByTimeAsync(60_000)
          return String(await outcome)
        }
        finally {
          vi.useRealTimers()
        }
      })

      thenStepSync('エラーが last event: none を含む', () => {
        expect(message).toMatch(/last event: none/)
      })
    })
  })

  it('応答が base64 の data URI でなければ、空のファイルを書かず、エラーにする', async () => {
    await explains('embed API で図を書き出す `exportViaEmbed` のテストです。書き出しの結果が `<svg/>` のように data URI ではない場合に、`is not a base64 data URI` を含む例外が発生することを確認します。')
    const exportViaEmbed = await givenStep('base64 でない応答を返す Playwright のテストダブル', async () => {
      const { launch } = mockPlaywright('<svg/>')

      vi.doMock('playwright', () => ({ chromium: { launch } }))
      const { exportViaEmbed } = await import('../../../../src/infra/drawio/screenshot.js')
      return exportViaEmbed
    })

    const error = await whenStep('svg を指定して書き出す', () => rejectionOf(exportViaEmbed('<root/>', { format: 'svg' })))

    await thenStep('data URI でないことを示す例外が発生する', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringMatching(/is not a base64 data URI/))
    })
  })

  it('ソースコードに、embed の公式のイベント名 init・load・export の定数が含まれる', async () => {
    await explains('`screenshot.ts` のソースを読んで調べるテストです。`EVENT_INIT`・`EVENT_LOAD`・`EVENT_EXPORT` が、それぞれ `init`・`load`・`export` として定義されていることを確認します。')
    const source = await givenStep('screenshot.ts のソース', () => readFileSync(SCREENSHOT_SRC, 'utf8'))

    const constants = await whenStep('イベント名の定数の宣言を探す', () => ({
      init: /EVENT_INIT\s*=\s*'init'/.exec(source)?.[0],
      load: /EVENT_LOAD\s*=\s*'load'/.exec(source)?.[0],
      export: /EVENT_EXPORT\s*=\s*'export'/.exec(source)?.[0],
    }))

    thenStepSync('init・load・export の定数が見つかる', () => {
      expect(constants.init).toBeDefined()
      expect(constants.load).toBeDefined()
      expect(constants.export).toBeDefined()
    })
  })

  it('ソースコードに、以前の回避策の文字列が残っていない', async () => {
    await explains('`screenshot.ts` のソースを読んで調べるテストです。以前の回避策で使っていた `fontsource`・`foreignObject`・`page.route` が含まれないことを確認します。')
    const source = await givenStep('screenshot.ts のソース', () => readFileSync(SCREENSHOT_SRC, 'utf8'))

    const leftovers = await whenStep('以前の回避策の文字列を探す', () => ({
      fontsource: /fontsource/i.exec(source)?.[0],
      foreignObject: /foreignObject/.exec(source)?.[0],
      route: /page\.route/.exec(source)?.[0],
    }))

    thenStepSync('以前の回避策の文字列が見つからない', () => {
      expect(leftovers.fontsource).toBeUndefined()
      expect(leftovers.foreignObject).toBeUndefined()
      expect(leftovers.route).toBeUndefined()
    })
  })
})
/* eslint-enable security/detect-non-literal-fs-filename */
