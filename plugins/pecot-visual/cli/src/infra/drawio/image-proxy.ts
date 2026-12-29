// embed.diagrams.net の editor は、SVG に埋め込む外部の画像を、画像の URL を付けて自分の /proxy に要求する。
// この要求を送信せずに受信し、画像を元の URL から直接取得して応答する。

import type { Browser, BrowserContext, Response } from 'playwright'

import { restoreProxiedImageUrls } from '../../domain/drawio/export.js'

const PROXY_HOST = 'embed.diagrams.net'
const PROXY_PATH = '/proxy'
const IMAGE_TIMEOUT_MS = 15_000

interface FetchedImage {
  readonly contentType: string
  readonly body: Buffer
}

/**
context のページが送る /proxy への要求を受信し、画像の内容で応答する。
画像を取得できないと SVG に /proxy の URL が残るので、その URL を元の URL へ戻す関数を返す。
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Playwright の型は可変
export async function answerImageProxy(browser: Readonly<Browser>, context: BrowserContext): Promise<(svg: string) => string> {
  await context.route(
    url => url.hostname === PROXY_HOST && url.pathname === PROXY_PATH,
    async (route) => {
      try {
        const source = new URL(route.request().url()).searchParams.get('url')
        const image = source === null ? undefined : await fetchImage(browser, source)
        await (image === undefined ? route.abort() : route.fulfill({ status: 200, ...image }))
      }
      catch {
        // 書き出しが先に終わると、ブラウザは閉じている
      }
    },
  )
  return restoreProxiedImageUrls
}

/**
画像を別のページで読み込み、応答の内容を返す。ブラウザのプロキシと証明書の設定を使用するため、Node.js からは取得しない。
画像として読み込めなければ undefined を返す。
*/
async function fetchImage(browser: Readonly<Browser>, source: string): Promise<FetchedImage | undefined> {
  const page = await browser.newPage()
  try {
    // リダイレクトがあると、最後の応答が画像になる
    let response: Response | undefined
    page.on('response', (received) => {
      response = received
    })
    const isImage = await page.evaluate(isLoadedAsImage, { source, timeoutMs: IMAGE_TIMEOUT_MS })
    return isImage && response !== undefined
      ? { contentType: (await response.headerValue('content-type')) ?? 'application/octet-stream', body: await response.body() }
      : undefined
  }
  finally {
    await page.close()
  }
}

// ブラウザ context で実行される。page.evaluate で注入される。
async function isLoadedAsImage({ source, timeoutMs }: Readonly<{ source: string, timeoutMs: number }>): Promise<boolean> {
  const image = new Image()
  image.src = source
  const timeout = new Promise<never>((_resolve, reject) => {
    setTimeout(reject, timeoutMs, new Error('image load timeout'))
  })
  try {
    await Promise.race([image.decode(), timeout])
    return true
  }
  catch {
    return false
  }
}
