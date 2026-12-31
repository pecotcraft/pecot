/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

import { Given, Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { launchChromium, type launchHeadless } from '../../../cli/src/infra/playwright/launch.js'
import { inWork } from './in-process-server.js'
import { localUrl, recordResponse } from './preview-request.js'
import { expectedPort, localPort, restartPreview, startPreview } from './slide-dev.js'

type Page = Awaited<ReturnType<Awaited<ReturnType<typeof launchHeadless>>['newPage']>>

const FEATURE_PORT = 4000
const COVER_PAGE = '/work/talk/pages/cover.md'
const LOCAL_URL = `http://localhost:${String(FEATURE_PORT)}/1`
const REMOTE_URL = `http://192.0.2.10:${String(FEATURE_PORT)}`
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

async function openPage(world: AssertWorld, url: string): Promise<Page> {
  const browser = await launchChromium()
  world.afterScenario.push(async () => {
    await browser.close()
  })
  // プレビューだけに接続する。プロキシの環境変数と、外部のフォントの取得の影響を受けない
  const context = await browser.newContext({ proxy: { server: UNREACHABLE_PROXY, bypass: new URL(url).hostname } })
  const page = await context.newPage()
  pages.set(world, page)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  return page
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

Given(/^IP アドレスが `192\.0\.2\.10` の(?:端末| PC )で、Slidev のプロジェクト `\/work\/talk` のプレビューがポート (\d+) で起動している$/, async function (this: AssertWorld, port: string) {
  await startPreview(this, Number(port))
})

Given(/^([12]) 枚目のスライドに、見出し「([^」]+)」がある$/, function (this: AssertWorld, slideNumber: string, heading: string) {
  requireHeading(this, slideNumber === '1' ? COVER_PAGE : '/work/talk/pages/section.md', heading)
})

Given('利用者がブラウザで 1 枚目のスライドを開いている', async function (this: AssertWorld) {
  const port = expectedPort(this, String(FEATURE_PORT))
  await openPage(this, `http://localhost:${String(port)}/1`)
  if (!await isDisplayed(this, SLIDES, '発表タイトル')) throw new Error('1 枚目のスライドが表示されませんでした')
})

When(/^利用者が、別の PC のブラウザで、プレビューを起動した PC の IP アドレスを指定して(スライド|発表者用の画面)を開く$/, async function (this: AssertWorld, screen: string) {
  await openPage(this, localUrl(this, `${REMOTE_URL}${screen === 'スライド' ? '/1' : '/presenter/1'}`))
})

When(/^エージェントが、1 枚目のスライドの見出しを「([^」]+)」に変更する$/, function (this: AssertWorld, heading: string) {
  const page = inWork(this, COVER_PAGE)
  writeFileSync(page, readFileSync(page, 'utf8').replace(/^heading: .*$/mu, () => `heading: ${heading}`))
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

// ---- 起動した PC とスマートフォンの画面 ----

const LINE = 'svg.absolute.top-0 > *'
const SYNC_WAIT_MS = 3000

const localPages = new WeakMap<AssertWorld, Page>()

async function openPresenter(world: AssertWorld, url: string): Promise<void> {
  await openPage(world, localUrl(world, url))
  if (!await isDisplayed(world, CURRENT_SLIDE, '発表タイトル')) throw new Error('発表者用の画面が表示されませんでした')
}

Given('起動した PC のブラウザが、localhost で 1 枚目のスライドを開いている', async function (this: AssertWorld) {
  localPages.set(this, await openPage(this, localUrl(this, LOCAL_URL)))
  if (!await isDisplayed(this, SLIDES, '発表タイトル')) throw new Error('1 枚目のスライドが表示されませんでした')
})

Given(/^スマートフォンのブラウザが、`(http:\/\/192\.0\.2\.10:\d+\/presenter\/1)` を開いている$/, async function (this: AssertWorld, url: string) {
  await openPresenter(this, url)
})

Given('スマートフォンのブラウザが、起動した PC の IP アドレスで発表者用の画面を開いている', async function (this: AssertWorld) {
  await openPresenter(this, `${REMOTE_URL}/presenter/1`)
})

Given(/^`(\/work\/talk\/slides\.md)` で、描き込みを保存する設定（`drawings\.persist: true`）が有効になっている$/, async function (this: AssertWorld, file: string) {
  const target = inWork(this, file)
  writeFileSync(target, readFileSync(target, 'utf8').replace(/^---\n/u, '---\ndrawings:\n  persist: true\n'))
  await restartPreview(this, FEATURE_PORT)
})

async function drawLine(world: AssertWorld): Promise<void> {
  const page = pageOf(world)
  const slide = page.locator(CURRENT_SLIDE)
  const box = await slide.boundingBox()
  if (box === null) throw new Error('1 枚目のスライドの位置を特定できませんでした')
  await page.getByRole('button', { name: 'Show drawing toolbar' }).click()
  const sent = page.waitForResponse(response => response.request().method() === 'POST' && response.url().includes('drawings'))
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5, { steps: 10 })
  await page.mouse.up()
  await sent
  await slide.locator(LINE).first().waitFor({ state: 'attached', timeout: DISPLAY_TIMEOUT_MS })
  world.attach(await page.screenshot(), { mediaType: 'image/png', fileName: 'スマートフォンの画面' })
}

When('利用者がスマートフォンの画面で、1 枚目のスライドに線を描く', async function (this: AssertWorld, _block: string) {
  await drawLine(this)
})

When('利用者が、スマートフォンの画面で 1 枚目のスライドに線を描く', async function (this: AssertWorld) {
  await drawLine(this)
})

Then('起動した PC のブラウザの 1 枚目のスライドに、線が表示されない', async function (this: AssertWorld) {
  const page = localPages.get(this)
  if (page === undefined) throw new Error('先に Given で起動した PC のブラウザを開いてください')
  await page.waitForTimeout(SYNC_WAIT_MS)
  this.attach(await page.screenshot(), { mediaType: 'image/png', fileName: '起動した PC の画面' })
  assert.equal(await page.locator(SLIDES).locator(LINE).count(), 0)
})

// ---- コードの編集欄 ----

const EDITOR = '.monaco-editor'
const SAVE_WAIT_MS = 2000

Given(/^1 枚目のスライドに、`(\/work\/talk\/snippets\/sample\.ts)` を保存できるコードの編集欄（`\{monaco-write\}`）がある$/, async function (this: AssertWorld, file: string) {
  mkdirSync(inWork(this, '/work/talk/snippets'), { recursive: true })
  writeFileSync(inWork(this, file), 'export const a = 1\n')
  const slide = inWork(this, '/work/talk/pages/cover.md')
  writeFileSync(slide, readFileSync(slide, 'utf8').replace(/^(---\n[\s\S]*?\n---\n)/u, '$1\n<<< @/snippets/sample.ts ts {monaco-write}\n'))
  await restartPreview(this, FEATURE_PORT)
})

Given(/^別の PC のブラウザが `(http:\/\/192\.0\.2\.10:\d+\/1)` を開き、編集欄のコードが `([^`]+)` に変更されている$/, async function (this: AssertWorld, url: string, code: string) {
  const page = await openPage(this, localUrl(this, url))
  const editor = page.locator(EDITOR).first()
  await editor.waitFor({ state: 'visible', timeout: DISPLAY_TIMEOUT_MS })
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText(code)
  await page.locator('.view-lines').getByText(code).first().waitFor({ state: 'visible', timeout: DISPLAY_TIMEOUT_MS })
})

When('利用者が別の PC のブラウザで、編集欄の保存のキーを押す', async function (this: AssertWorld, key: string) {
  const page = pageOf(this)
  await page.keyboard.press(key.replace('Ctrl', 'ControlOrMeta').replace(/\+S$/u, '+s'))
  await page.waitForTimeout(SAVE_WAIT_MS)
  this.attach(await page.screenshot(), { mediaType: 'image/png', fileName: '別の PC の画面' })
})

// ---- ほかのサイトのページ ----

Given(/^起動した PC のブラウザが、ほかのサイトのページ `http:\/\/localhost:(\d+)` を開いている$/, async function (this: AssertWorld, featurePort: string) {
  const port = await localPort(this, Number(featurePort))
  const server = createServer((_request, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end('<!doctype html><title>other site</title>')
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  this.afterScenario.push(async () => {
    server.close()
    server.closeAllConnections()
    await once(server, 'close')
  })
  await openPage(this, `http://localhost:${String(port)}/`)
})

When(/^`http:\/\/localhost:\d+` のページが、次の内容を `(\/__slidev\/slides\/1\.json)` に POST で送信する$/, async function (this: AssertWorld, route: string, body: string) {
  const page = pageOf(this)
  const target = `http://localhost:${String(expectedPort(this, String(FEATURE_PORT)))}${route}`
  const received = page.waitForResponse(target)
  await page.evaluate(async ({ url, content }) => {
    await fetch(url, { method: 'POST', mode: 'no-cors', body: content })
  }, { url: target, content: body })
  const response = await received
  recordResponse(this, { status: response.status(), body: '' })
})
