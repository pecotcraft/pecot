// Playwright の headless shell のダウンロード。
//
// MCP サーバは、接続のタイムアウトに収めるため、起動時にはダウンロードしない。
// ブラウザを使うツールが、起動できるブラウザが無いと分かったときに呼ぶ (mcp/tools/_shared.ts の ensureChromium)。

import { createRequire } from 'node:module'
import path from 'node:path'

import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import { spawnPromise } from '../_shared/process.js'

/**
ダウンロードの上限時間 (ms)。計測では 33 秒。
tools/call は 1 件ずつ実行され、ダウンロード中はほかのツールが待つので、待ち続けずに理由付きで失敗させる。
*/
const INSTALL_TIMEOUT_MS = 300_000

/**
Playwright がブラウザを置くディレクトリ。判定できないときは undefined。

利用者に場所を示すための値で、ダウンロード済みかの判定には使わない。PLAYWRIGHT_BROWSERS_PATH を尊重する。
`0` はパッケージ同梱位置を指す特殊値で、場所を特定できないため undefined を返す。
*/
export function browsersRoot(): string | undefined {
  const override = process.env['PLAYWRIGHT_BROWSERS_PATH']
  if (override === '0') return undefined
  if (override !== undefined && override !== '') return override
  const home = process.env['HOME']
  return home === undefined || home === '' ? undefined : path.join(home, '.cache', 'ms-playwright')
}

/**
`playwright` パッケージの CLI エントリの絶対パス。

`playwright/cli.js` は package.json の exports に載っていないため直接は解決できない。
exports に載っている `playwright/package.json` からパッケージ root を求めて join する。
*/
export function resolvePlaywrightCli(): string {
  const require_ = createRequire(import.meta.url)
  return path.join(path.dirname(require_.resolve('playwright/package.json')), 'cli.js')
}

/**
`playwright install chromium --only-shell` を実行する。同時に実行しても、Playwright のロックが 1 つずつ進める。

env は利用者の環境のものを引き継ぐ。
PLAYWRIGHT_DOWNLOAD_HOST・HTTPS_PROXY・NODE_EXTRA_CA_CERTS などの通信の指定が、利用者の環境の変数で行われるため。
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変
export async function installChromium(signal?: AbortSignal, resolveCli: () => string = resolvePlaywrightCli): Promise<SpawnResult> {
  return await spawnPromise(
    process.execPath,
    [resolveCli(), 'install', 'chromium', '--only-shell'],
    {
      // interface-env: none
      env: process.env,
      timeoutMs: INSTALL_TIMEOUT_MS,
      signal,
    },
  )
}
