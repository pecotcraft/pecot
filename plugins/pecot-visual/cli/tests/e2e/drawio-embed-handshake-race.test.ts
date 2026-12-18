// CUJ: embed が init を送った後に handshake の設置が遅れても、SVG が書き出せる（exportViaEmbed。embed は init を再送しない）。
// embed.diagrams.net を route でローカル HTML に差し替え、handshake の設置を 4 秒遅らせて、旧実装の取りこぼしを実 Chromium で固定する。

import { chromium, type Browser, type Page } from 'playwright'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { attachContent } from '../_helpers/attach.js'
import { isChromiumCached } from '../_helpers/pecotv-e2e-run.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'

const EMBED_URL_PATTERN = 'https://embed.diagrams.net/**'
const HANDSHAKE_DELAY_MS = 4000
// 旧実装は取りこぼして 60 秒待つ。それより十分手前で失敗にする。
const TEST_TIMEOUT_MS = 30_000
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'

// init を即座に送り、load → export の action に応える最小の embed。
const FAKE_EMBED_HTML = `<!doctype html><html><body><script>
const send = (message) => parent.postMessage(JSON.stringify(message), '*')
addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data))
  if (message.action === 'load') send({ event: 'load' })
  else if (message.action === 'export') {
    send({ event: 'export', data: 'data:image/svg+xml;base64,' + btoa(${JSON.stringify(SVG)}) })
  }
})
send({ event: 'init' })
</script></body></html>`

const launchedBrowsers: Browser[] = []

afterEach(async () => {
  vi.doUnmock('../../src/infra/playwright/launch.js')
  vi.resetModules()
  for (const browser of launchedBrowsers.splice(0)) await browser.close()
})

/**
実 Chromium を起動し、embed をローカルのテストダブルに差し替え、setContent の完了後に Node 側を止める。
*/
function mockLaunchWithSlowHandshake(): void {
  vi.doMock('../../src/infra/playwright/launch.js', () => ({
    launchChromium: async (): Promise<Browser> => {
      const browser = await chromium.launch({ headless: true })
      launchedBrowsers.push(browser)
      const newPage = browser.newPage.bind(browser)
      // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Playwright の型に従う
      browser.newPage = async (...arguments_: Parameters<Browser['newPage']>): Promise<Page> => {
        const page = await newPage(...arguments_)
        await page.route(EMBED_URL_PATTERN, async (route) => {
          await route.fulfill({ status: 200, contentType: 'text/html', body: FAKE_EMBED_HTML })
        })
        const setContent = page.setContent.bind(page)
        // setContent が返ってから handshake を設置する page.evaluate に進むまでの間に、Node 側が止まった状況を作る。
        // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Playwright の型に従う
        page.setContent = async (...contentArguments: Parameters<Page['setContent']>): Promise<void> => {
          await setContent(...contentArguments)
          await new Promise((resolve) => {
            setTimeout(resolve, HANDSHAKE_DELAY_MS)
          })
        }
        return page
      }
      return browser
    },
  }))
}

describe.skipIf(!isChromiumCached())('exportViaEmbed の handshake', () => {
  it('handshake の設置が遅れても、先に届いた init を取りこぼさず SVG を返す', async () => {
    await explains('`exportViaEmbed` の埋め込み画面との初期通信のテストです。Node.js 側の受信の準備が 4 秒遅れても、先に届いた `init` を取りこぼさず、期待どおりの SVG を制限時間内に返すことを確認します。')
    givenStepSync('起動が遅い handshake のテストダブルに差し替えられている', () => {
      mockLaunchWithSlowHandshake()
    })
    const { exportViaEmbed } = await import('../../src/infra/drawio/screenshot.js')

    const started = performance.now()
    const exported = await whenStep('SVG で書き出す', () => exportViaEmbed('<mxfile/>', { format: 'svg' }))

    await attachContent('書き出した SVG', exported, '.svg')
    await thenStep('書き出した SVG が受信した内容と一致し、所要時間が上限に収まる', () => {
      expect(exported.toString('utf8')).toBe(SVG)
      expect(performance.now() - started).toBeLessThan(TEST_TIMEOUT_MS)
    })
  }, TEST_TIMEOUT_MS)
})
