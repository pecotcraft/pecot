// build した MCP サーバに読み込ませて、Chrome と Edge がインストールされていない環境にする。
// headless shell は実物の Playwright が起動する
import { createRequire } from 'node:module'

const { chromium } = createRequire(new URL('../../../cli/package.json', import.meta.url))('playwright')
const launch = chromium.launch.bind(chromium)

chromium.launch = async (options) => {
  if (options?.channel !== undefined) throw new Error(`browserType.launch: Chromium distribution '${options.channel}' is not found`)
  return await launch(options)
}
