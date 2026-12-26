import { AfterAll } from '@cucumber/cucumber'
import { chromium } from 'playwright'
import type { Browser } from 'playwright'

const state: { browser?: Browser } = {}

// Chromium は、ブラウザを使用する最初の step で 1 回だけ起動する
export async function browser(): Promise<Browser> {
  state.browser ??= await chromium.launch()
  return state.browser
}

AfterAll(async () => {
  await state.browser?.close()
})
