/**
@module-tag component-integration
*/
// embed.diagrams.net の /proxy への要求に、画像を直接取得して応答する処理のテスト。ブラウザはテストダブルに置き換える。

import type { Browser, BrowserContext } from 'playwright'
import { describe, expect, it, vi } from 'vitest'

import { answerImageProxy } from '../../../../src/infra/drawio/image-proxy.js'
import { explains } from '../../../_helpers/explains.js'
import { testFeature } from '../../../_helpers/test-feature.js'
import { givenStep, thenStepSync, whenStep } from '../../../_helpers/step.js'

testFeature('PV-MCP-DRAWIO_EXPORT')

const IMAGE_URL = 'https://intranet.example.com/logo.png'
const PROXY_URL = `https://embed.diagrams.net/proxy?url=${encodeURIComponent(IMAGE_URL)}`

// isImage は、画像のページが URL を画像として読み込めたかどうか
async function proxyWith(isImage: boolean) {
  const isLoaded = vi.fn<(function_: unknown, argument: unknown) => Promise<boolean>>(() => Promise.resolve(isImage))
  const close = vi.fn(() => Promise.resolve())
  const response = { headerValue: () => Promise.resolve('image/png'), body: () => Promise.resolve(Buffer.from('png')) }
  const page = {
    on: (_event: string, listener: (received: unknown) => void) => {
      listener(response)
    },
    evaluate: isLoaded,
    close,
  }
  const register = vi.fn<(isTarget: (url: Readonly<URL>) => boolean, answer: (route: unknown) => Promise<void>) => Promise<void>>(() => Promise.resolve())
  // eslint-disable-next-line no-restricted-syntax -- 使用するメソッドだけのテストダブルを Playwright の型にする
  await answerImageProxy({ newPage: () => Promise.resolve(page) } as unknown as Browser, { route: register } as unknown as BrowserContext)
  const [handler] = register.mock.calls
  if (handler === undefined) throw new Error('route が登録されていません')
  const route = { request: () => ({ url: () => PROXY_URL }), fulfill: vi.fn(() => Promise.resolve()), abort: vi.fn(() => Promise.resolve()) }
  return { isTarget: handler[0], answer: handler[1], route, isLoaded, close }
}

describe('answerImageProxy', () => {
  it('proxy への要求があると、画像を元の URL から取得して応答する', async () => {
    await explains('SVG に埋め込む画像の要求に応答する `answerImageProxy` のテストです。`embed.diagrams.net/proxy` への要求の場合に、画像の元の URL を別のページで読み込み、取得した内容で応答することを確認します。')
    const proxy = await givenStep('元の URL から画像を取得できるブラウザのテストダブル', () => proxyWith(true))

    await whenStep('proxy への要求に応答する', () => proxy.answer(proxy.route))

    thenStepSync('元の URL を読み込み、取得した画像で応答する', () => {
      expect(proxy.isLoaded.mock.calls[0]?.[1]).toMatchObject({ source: IMAGE_URL })
      expect(proxy.route.fulfill).toHaveBeenCalledWith({ status: 200, contentType: 'image/png', body: Buffer.from('png') })
      expect(proxy.close).toHaveBeenCalledTimes(1)
    })
  })

  it('画像を取得できないと、要求を送信せずに中断する', async () => {
    await explains('SVG に埋め込む画像の要求に応答する `answerImageProxy` のテストです。元の URL から画像を読み込めない場合に、要求を中断し、応答しないことを確認します。')
    const proxy = await givenStep('元の URL から画像を取得できないブラウザのテストダブル', () => proxyWith(false))

    await whenStep('proxy への要求に応答する', () => proxy.answer(proxy.route))

    thenStepSync('要求を中断する', () => {
      expect(proxy.route.abort).toHaveBeenCalledTimes(1)
      expect(proxy.route.fulfill).not.toHaveBeenCalled()
    })
  })

  it('embed.diagrams.net の proxy 以外の要求は、受信しない', async () => {
    await explains('SVG に埋め込む画像の要求に応答する `answerImageProxy` のテストです。`embed.diagrams.net` のスクリプトと、ほかのホストの `/proxy` の URL の場合に、受信する対象にならないことを確認します。')
    const { isTarget } = await givenStep('画像の要求に応答するブラウザのテストダブル', () => proxyWith(true))

    const matched = await whenStep('URL ごとに、受信の対象かを判定する', () => (
      [PROXY_URL, 'https://embed.diagrams.net/js/app.min.js', 'https://intranet.example.com/proxy?url=a'].map(url => isTarget(new URL(url)))
    ))

    thenStepSync('proxy の URL だけが対象になる', () => {
      expect(matched).toEqual([true, false, false])
    })
  })
})
