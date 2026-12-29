/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { launchChromium, type launchHeadless } from '../../../cli/src/infra/playwright/launch.js'
import { inWork } from './in-process-server.js'
import { expectedPort, startPreview } from './slide-dev.js'

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof launchHeadless>>['newPage']>>

const FEATURE_PORT = 4000
const UNREACHABLE_PROXY = 'http://127.0.0.1:9'
const DISPLAY_TIMEOUT_MS = 30_000
const SLIDES = '#slide-content'
const CURRENT_SLIDE = '.grid-section.main'
const NEXT_SLIDE = '.grid-section.next'

const pages = new WeakMap<AssertWorld, Page>()

function pageOf(world: AssertWorld): Page {
  const page = pages.get(world)
  if (page === undefined) throw new Error('先にブラウザでプレビューを開いてください')
  return page
}

// ほかの端末からの接続と同じ経路になるよう、ループバックではないアドレスを使用する
function externalAddress(): string {
  const address = Object.values(networkInterfaces()).flat().find(entry => entry !== undefined && !entry.internal && entry.family === 'IPv4')?.address
  if (address === undefined) throw new Error('ループバックではない IPv4 アドレスがありません')
  return address
}

async function openPage(world: AssertWorld, url: string): Promise<void> {
  const browser = await launchChromium()
  world.afterScenario.push(async () => {
    await browser.close()
  })
  // プレビューだけに接続する。プロキシの環境変数と、外部のフォントの取得の影響を受けない
  const context = await browser.newContext({ proxy: { server: UNREACHABLE_PROXY, bypass: new URL(url).hostname } })
  const page = await context.newPage()
  pages.set(world, page)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
}

async function isDisplayed(world: AssertWorld, area: string, heading: string): Promise<boolean> {
  const page = pageOf(world)
  try {
    await page.locator(area).getByRole('heading', { name: heading, exact: true }).waitFor({ state: 'visible', timeout: DISPLAY_TIMEOUT_MS })
    return true
  }
  catch {
    return false
  }
  finally {
    world.attach(await page.screenshot(), { mediaType: 'image/png', fileName: 'プレビューの画面' })
  }
}

function requireHeading(world: AssertWorld, file: string, heading: string): void {
  const source = readFileSync(inWork(world, file), 'utf8')
  if (!source.includes(`heading: ${heading}\n`)) throw new Error(`${file} の見出しが「${heading}」ではありません: ${source}`)
}

Given(/^IP アドレスが `192\.0\.2\.10` の端末で、Slidev のプロジェクト `\/work\/talk` のプレビューがポート (\d+) で起動している$/, async function (this: AssertWorld, port: string) {
  await startPreview(this, Number(port))
})

Given(/^1 枚目のスライドに、見出し「([^」]+)」がある$/, function (this: AssertWorld, heading: string) {
  requireHeading(this, '/work/talk/pages/cover.md', heading)
})

Given(/^1 枚目のスライドに見出し「([^」]+)」があり、2 枚目のスライドに見出し「([^」]+)」がある$/, function (this: AssertWorld, first: string, second: string) {
  requireHeading(this, '/work/talk/pages/cover.md', first)
  requireHeading(this, '/work/talk/pages/section.md', second)
})

Given('利用者がブラウザで 1 枚目のスライドを開いている', async function (this: AssertWorld) {
  const port = expectedPort(this, String(FEATURE_PORT))
  await openPage(this, `http://localhost:${String(port)}/1`)
  if (!await isDisplayed(this, SLIDES, '発表タイトル')) throw new Error('1 枚目のスライドが表示されませんでした')
})

When('利用者がほかの端末のブラウザで次の URL を開く', async function (this: AssertWorld, block: string) {
  const url = new URL(block)
  url.hostname = externalAddress()
  url.port = String(expectedPort(this, url.port))
  await openPage(this, url.href)
})

When(/^エージェントが `(\/work\/talk\/pages\/cover\.md)` の `heading` を次の値に変更する$/, function (this: AssertWorld, file: string, heading: string) {
  const target = inWork(this, file)
  writeFileSync(target, readFileSync(target, 'utf8').replace(/^heading: .*$/mu, () => `heading: ${heading}`))
})

Then(/^見出し「([^」]+)」が表示される$/, async function (this: AssertWorld, heading: string) {
  assert.equal(await isDisplayed(this, SLIDES, heading), true)
})

Then(/^1 枚目のスライドの見出し「([^」]+)」が表示される$/, async function (this: AssertWorld, heading: string) {
  assert.equal(await isDisplayed(this, CURRENT_SLIDE, heading), true)
})

Then(/^次のスライドの見出し「([^」]+)」が表示される$/, async function (this: AssertWorld, heading: string) {
  assert.equal(await isDisplayed(this, NEXT_SLIDE, heading), true)
})

Then(/^利用者が再読み込みの操作をしなくても、1 枚目のスライドの見出しが「([^」]+)」になる$/, async function (this: AssertWorld, heading: string) {
  assert.equal(await isDisplayed(this, SLIDES, heading), true)
})
