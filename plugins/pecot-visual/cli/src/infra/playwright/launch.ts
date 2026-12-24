// headless のブラウザの起動。利用者の環境の Chrome・Edge を先に試し、起動できなければ Playwright の headless shell を使う。
//
// draw.io の描画と PDF への変換 (infra/drawio)、slidev-to-pptx の pipeline が使う。ブラウザが無いときのダウンロードは、ツール (mcp/tools/_shared.ts) が先に済ませる。

import { chromium, type Browser } from 'playwright'

/**
利用者の環境にあるブラウザ。Playwright の channel の名前。
*/
export type BrowserChannel = 'chrome' | 'msedge'

const CHANNELS: readonly BrowserChannel[] = ['chrome', 'msedge']

/**
Chrome・Edge の起動を待つ上限 (ms)。
組織のポリシーで遠隔操作を禁止した Chrome は、終了せずに応答しない。Playwright の既定の 3 分は待たない。
*/
const CHANNEL_LAUNCH_TIMEOUT_MS = 30_000

/**
このプロセスで起動に失敗した Chrome・Edge。描画のたびに時間切れを待たないために覚える。
*/
const unusableChannels = new Map<BrowserChannel, unknown>()

/**
channel を指定するとそのブラウザを、省略すると Playwright の headless shell を起動する。
*/
export async function launchHeadless(channel?: BrowserChannel): Promise<Browser> {
  if (channel === undefined) return await chromium.launch({ headless: true })
  if (unusableChannels.has(channel)) throw unusableChannels.get(channel)
  try {
    return await chromium.launch({ headless: true, channel, timeout: CHANNEL_LAUNCH_TIMEOUT_MS })
  }
  catch (error: unknown) {
    // インストールされていないことの確認は一瞬で済む。後からインストールしたブラウザを使えるように、覚えない。
    if (!isChannelMissing(error)) unusableChannels.set(channel, error)
    throw error
  }
}

function isChannelMissing(error: unknown): boolean {
  return /Chromium distribution '[^']+' is not (?:found|supported)/.test(String(error))
}

/**
Chrome・Edge・headless shell の順に起動を試し、最初に起動したブラウザを返す。
どれも起動できなければ、headless shell の失敗を投げる。
*/
export async function launchChromium(): Promise<Browser>
export async function launchChromium<Launched>(launch: (channel?: BrowserChannel) => Promise<Launched>): Promise<Launched>
export async function launchChromium(launch: (channel?: BrowserChannel) => Promise<unknown> = launchHeadless): Promise<unknown> {
  for (const channel of CHANNELS) {
    try {
      return await launch(channel)
    }
    catch {
      // 次のブラウザを試す。
    }
  }
  return await launch()
}
