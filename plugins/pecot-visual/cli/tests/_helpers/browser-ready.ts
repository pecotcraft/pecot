import { launchChromium } from '../../src/infra/playwright/launch.js'

export const BROWSER_SKIP_NOTE = 'ブラウザを起動できない（Chrome・Edge・Playwright の Chromium のどれかが要る）'

/**
実行ホストでブラウザを起動できるか。ツールと同じ処理で確かめる。
*/
export async function isBrowserReady(): Promise<boolean> {
  try {
    const browser = await launchChromium()
    await browser.close()
    return true
  }
  catch {
    return false
  }
}
