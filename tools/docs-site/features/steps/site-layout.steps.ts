import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { closeSync, openSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { AfterAll, Given, Then, When } from '@cucumber/cucumber'
import type { Page } from 'playwright'

import { browser } from './browser.js'
import { INDEX_PAGE, OPENED_PAGE_NAMES, pagePath, SEARCH_PAGE, TOOL_LISTS } from './pages.js'
import { literal, REPO_ROOT, temporaryDirectory } from './world.js'
import type { PageContents, PageMeasurement, RequirementsWorld, Site } from './world.js'

const PROJECT_ROOT = path.join(REPO_ROOT, 'tools/docs-site')
// パソコンの幅は、テーマが右側に目次を表示する幅（xl）より広い
export const DESKTOP = 1440
const WIDER = 1920
const PHONE = 390
const SKIPPED_DIRECTORIES = new Set(['_static', '_sources', '.doctrees'])
// permalink.html は sphinx-needs の転送のページで、テーマの形を持たない
const REDIRECT_PAGE = 'permalink.html'
// 50rem（800 px）に、測定の誤差の 1 px を加えた幅
const TEXT_LIMIT = 801
// 画面の端からヘッダーの内容までの余白と、中央に配置した内容の左右の余白の差の、上限の px
const HEADER_MARGIN = 32
const CENTER_TOLERANCE = 2
const EMPTY_TOLERANCE = 2
const REPORT_PAGE = 'test-report/index.html'
// ドキュメントサイトに載せる、プラグインと pecot-actions
const RELEASED = ['pecot-actions', 'pecot-coordinator', 'pecot-tools', 'pecot-visual', 'pecot-workflow'] as const

const sites = new Map<string, Site>()
// 同じ幅で開いた同じページは、シナリオをまたいで 1 回だけ測定する
const measured = new Map<string, PageMeasurement>()

function htmlPages(directory: string, prefix: string): string[] {
  const pages: string[] = []
  const entries = readdirSync(directory, { withFileTypes: true })
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name)) pages.push(...htmlPages(path.join(directory, entry.name), relative))
    else if (entry.isFile() && entry.name.endsWith('.html')) pages.push(relative)
  }
  return pages
}

// docs の target と同じく、要件の JSON を作成してから、side の環境変数の側としてサイトを作成する
function buildSite(side: Readonly<Record<string, string>>): Site {
  const directory = temporaryDirectory()
  const kept = Object.entries(process.env).filter(([key]) => !key.startsWith('PECOT_SITE_'))
  const environment = { ...Object.fromEntries(kept), ...side }
  const requirements = path.join(directory, 'requirements.json')
  // 出力は execFileSync の maxBuffer の既定値（1 MiB）を超えるので、ファイルに直接書き込む
  const file = openSync(requirements, 'w')
  try {
    execFileSync('pnpm', ['exec', 'tsx', 'src/cli.ts', 'requirements'], { cwd: PROJECT_ROOT, stdio: ['ignore', file, 'inherit'] })
  }
  finally {
    closeSync(file)
  }
  const output = path.join(directory, 'site')
  execFileSync('uv', ['run', '--locked', '--project', 'docs', 'sphinx-build', '-W', '-q', '-D', `iface_requirements=${requirements}`, '-b', 'html', 'docs', output], {
    cwd: PROJECT_ROOT,
    env: environment,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  const pages = htmlPages(output, '').filter(page => page !== REDIRECT_PAGE).toSorted((a, b) => a.localeCompare(b))
  return { directory, output, pages }
}

// 同じ側のサイトは、シナリオをまたいで 1 回だけ作成する
function useSite(world: RequirementsWorld, side: Readonly<Record<string, string>>): void {
  const key = JSON.stringify(side)
  const built = sites.get(key) ?? buildSite(side)
  sites.set(key, built)
  world.site = built
}

export function siteOf(world: RequirementsWorld): Site {
  assert.ok(world.site, 'Given の step が、サイトを作成していない')
  return world.site
}

// サイトの中のパスにしたリンクの先。`#` の後ろは除外する
export function pathsOf(world: RequirementsWorld, links: readonly string[]): readonly string[] {
  return links.filter(link => link.startsWith('file:')).map(link => path.relative(siteOf(world).output, fileURLToPath(link.split('#', 1)[0] ?? '')))
}

AfterAll(() => {
  for (const built of sites.values()) rmSync(built.directory, { recursive: true, force: true })
})

export async function open(site: Site, width: number, page: string): Promise<Page> {
  const chromium = await browser()
  const tab = await chromium.newPage({ viewport: { width, height: 900 } })
  await tab.goto(pathToFileURL(path.join(site.output, page)).href)
  return tab
}

const HEADER_ITEMS = 'header .container:not(.pecot-site-row) a, header .container:not(.pecot-site-row) button'
const FOOTER_ITEMS = 'footer a, footer span'

// tsx が名前のある関数に付ける補助の関数は、ブラウザに無い。ブラウザで実行する関数の中では、関数に名前を付けない
export async function readContents(tab: Page): Promise<PageContents> {
  return await tab.evaluate(() => {
    const sections = [...document.querySelectorAll('#content section')]
    const parameters = sections.find(section => ['引数', '入力'].includes(section.querySelector(':scope > h2')?.textContent.trim() ?? ''))
    const menu = document.querySelector('#left-sidebar')
    const menuBox = menu?.getBoundingClientRect()
    const isMenuShown = menuBox !== undefined && menuBox.width > 0 && menuBox.right > 0
    const menuLinks = isMenuShown ? [...(menu?.querySelectorAll('a') ?? [])].map(link => link.href) : []
    const notice = document.querySelector('.pecot-site')
    const title = document.querySelector('#content h1')
    const lead = [...(title?.parentElement?.querySelectorAll(':scope > p') ?? [])].find(element => !element.classList.contains('iface-tool-name'))
    return {
      lead: lead?.textContent.trim() ?? '',
      descriptionRows: [...document.querySelectorAll('#content table')].flatMap((table) => {
        const column = [...table.querySelectorAll(':scope thead th')].findIndex(cell => cell.textContent.trim() === '説明')
        if (column === -1) return []
        return [...table.querySelectorAll(':scope tbody tr')].map((row) => {
          const cells = [...row.querySelectorAll(':scope td')].map(cell => cell.textContent.trim())
          return { cells, description: cells[column] ?? '' }
        })
      }),
      headings: [...document.querySelectorAll('#content h2')].map(element => element.textContent.trim()),
      parameters: [...(parameters?.querySelectorAll(':scope dt.sig .sig-name') ?? [])].map(element => element.textContent.trim()),
      about: [...document.querySelectorAll('.iface-about dt, .iface-about dd')].map(element => element.textContent.trim()),
      tableLinks: [...document.querySelectorAll<HTMLAnchorElement>('#content table a.reference.internal')].map(link => link.href),
      listLinks: [...document.querySelectorAll<HTMLAnchorElement>('#content .toctree-wrapper a')].map(link => link.href),
      contentLinks: [...document.querySelectorAll<HTMLAnchorElement>('#content a.reference.internal')].map((link): [string, string] => [link.textContent.trim(), link.href]),
      headerLinks: [...document.querySelectorAll('header .container:not(.pecot-site-row) a')]
        .filter(link => link.getBoundingClientRect().width > 0).map(link => link.textContent.trim()),
      menuLinks,
      notice: (notice?.querySelector('span')?.textContent ?? '').trim(),
      noticeLinks: notice === null ? [] : [...notice.querySelectorAll('a')].map((link): [string, string] => [link.textContent.trim(), link.getAttribute('href') ?? '']),
      footer: (document.querySelector('footer nav')?.textContent ?? '').replaceAll(/\s+/gv, ' ').trim(),
      // 索引のページの表（indextable）は、項目を 2 列に並べるための表なので、本文の表に数えない
      tables: [...document.querySelectorAll('#content table:not(.indextable)')].map((table) => {
        const region = table.closest('[role="region"]')
        return {
          isWide: table.getBoundingClientRect().width > innerWidth,
          isScrollable: region !== null && ['auto', 'scroll'].includes(getComputedStyle(region).overflowX) && region.scrollWidth > region.clientWidth,
          isFocusable: region?.getAttribute('tabindex') === '0',
          name: region?.getAttribute('aria-label') ?? '',
        }
      }),
    }
  })
}

async function measure(tab: Page, width: number, page: string): Promise<PageMeasurement> {
  const [headerEdges = [Infinity, Infinity], footerEdges = [0, Infinity]] = await tab.evaluate(selectors => selectors.map((selector): [number, number] => {
    const boxes = [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).filter(box => box.width > 0)
    return [Math.min(...boxes.map(box => box.left)), innerWidth - Math.max(...boxes.map(box => box.right))]
  }), [HEADER_ITEMS, FOOTER_ITEMS] as const)
  const rightGap = await tab.evaluate(() => {
    const sidebar = document.querySelector('#right-sidebar')
    if (sidebar !== null) return -sidebar.getBoundingClientRect().width
    const content = document.querySelector('#content')
    const frame = document.querySelector('main')?.parentElement
    if (content === null || frame === undefined || frame === null) return Infinity
    const inner = frame.getBoundingClientRect().right - Number(getComputedStyle(frame).paddingRight.replace('px', ''))
    return Math.round(inner - content.getBoundingClientRect().right)
  })
  const values = await tab.evaluate(() => {
    const texts = [...document.querySelectorAll('#content p, #content li')].filter(element => element.closest('table') === null)
    const icon = document.querySelector('h1 a.headerlink > svg')
    return {
      scrollWidth: document.documentElement.scrollWidth,
      widestText: Math.max(0, ...texts.map(element => element.getBoundingClientRect().width)),
      headingLinksWithoutIcon: [...document.querySelectorAll('a.headerlink')].filter(link => link.querySelector('svg') === null).length,
      headingLinksWithMark: [...document.querySelectorAll('a.headerlink')].filter(link => link.textContent.includes('¶')).length,
      titleIcon: icon === null ? 'missing' : getComputedStyle(icon).visibility,
      footerLinks: [...document.querySelectorAll('footer a')].map(link => link.getAttribute('href') ?? ''),
    }
  })
  const contents = await readContents(tab)
  return { width, page, headerEdges, footerEdges, rightGap, contents, ...values }
}

// サイトのページを、widths の幅の画面で順に開いて測定する
async function visit(world: RequirementsWorld, widths: readonly number[], pages: readonly string[]): Promise<void> {
  const site = siteOf(world)
  const results: PageMeasurement[] = []
  let shot: Buffer | undefined
  for (const width of widths) {
    for (const page of pages) {
      const key = `${site.output} ${String(width)} ${page}`
      const cached = measured.get(key)
      if (cached !== undefined) {
        results.push(cached)
        continue
      }
      const tab = await open(site, width, page)
      const result = await measure(tab, width, page)
      shot ??= await tab.screenshot({ fullPage: true, animations: 'disabled' })
      await tab.close()
      measured.set(key, result)
      results.push(result)
    }
  }
  if (shot !== undefined) world.attach(shot, 'image/png')
  world.measurements = results
}

// タイトルのリンクのアイコンを確認する 2 つのページ
const TITLE_PAGES = ['pecot-workflow の「ツール」のページ', 'MCP のツール `issue_check` のページ'] as const

// 条件に当てはまる測定を、`幅 <幅> px の <ページ>` の一覧にする
function violations(world: RequirementsWorld, isViolated: (measurement: PageMeasurement) => boolean): readonly string[] {
  assert.notDeepEqual(world.measurements, [], 'When の step が、ページを 1 つも開いていない')
  return world.measurements.filter(measurement => isViolated(measurement)).map(({ width, page }) => `幅 ${String(width)} px の ${page}`)
}

Given(literal('開発版のドキュメントサイトがある'), function (this: RequirementsWorld) {
  useSite(this, { PECOT_SITE_SIDE: 'dev' })
})

Given(literal('リリース版のテストレポートに、pecot-tools の結果が無い'), function (this: RequirementsWorld) {
  this.unreportedPlugin = 'pecot-tools'
})

Given(literal('リリース版のドキュメントサイトがある'), function (this: RequirementsWorld) {
  useSite(this, { PECOT_SITE_SIDE: 'release', PECOT_SITE_REPORT_PLUGINS: RELEASED.filter(name => name !== this.unreportedPlugin).join(',') })
})

Given(literal('プルリクエスト #123 のプレビューのドキュメントサイトがある'), function (this: RequirementsWorld) {
  useSite(this, { PECOT_SITE_SIDE: 'pr', PECOT_SITE_PR: '123' })
})

When(literal('利用者が、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP], siteOf(this).pages)
})

When(literal('利用者が、パソコンの幅の画面で、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP], siteOf(this).pages)
})

When(literal('利用者が、スマートフォンの幅の画面で、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [PHONE], siteOf(this).pages)
})

When(literal('利用者が、パソコンの幅の画面と、さらに広い画面で、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP, WIDER], siteOf(this).pages)
})

When(literal('利用者が、パソコンの幅の画面と、さらに広い画面で、検索のページを除くすべてのページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP, WIDER], siteOf(this).pages.filter(page => page !== SEARCH_PAGE))
})

When(literal('利用者が、パソコンの幅の画面と、さらに広い画面で、MCP のツール `issue_check` のページと索引のページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP, WIDER], [pagePath('MCP のツール `issue_check` のページ'), INDEX_PAGE])
})

When(literal('利用者が、パソコンの幅の画面と、さらに広い画面で、トップページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP, WIDER], [pagePath('トップページ')])
})

When(literal('利用者が、パソコンの幅の画面で、MCP のツール `issue_check` のページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP], [pagePath('MCP のツール `issue_check` のページ')])
})

When(literal('利用者が、パソコンの幅の画面で、action `board sync` のページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP], [pagePath('action `board sync` のページ')])
})

When(literal('利用者が、製品ごとのツールの一覧のページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP], TOOL_LISTS)
})

When(literal('利用者が、pecot-workflow の「ツール」のページと MCP のツール `issue_check` のページを開く'), async function (this: RequirementsWorld) {
  await visit(this, [DESKTOP], TITLE_PAGES.map(name => pagePath(name)))
})

// シナリオの一時のリポから作成したサイトのページは、Then が HTML を読むので、パスだけを決める
for (const name of OPENED_PAGE_NAMES) {
  When(literal(`利用者が、${name}を開く`), async function (this: RequirementsWorld) {
    this.openedPage = pagePath(name)
    if (this.site !== undefined) await visit(this, [DESKTOP], [this.openedPage])
  })
}

Given(literal('利用者が、スマートフォンの幅の画面で、MCP のツール `issue_check` のページを開いた'), async function (this: RequirementsWorld) {
  const page = pagePath('MCP のツール `issue_check` のページ')
  this.openTabs = [{ tab: await open(siteOf(this), PHONE, page), width: PHONE, page }]
})

Given(literal('利用者が、pecot-workflow の「ツール」のページと MCP のツール `issue_check` のページを開いた'), async function (this: RequirementsWorld) {
  for (const name of TITLE_PAGES) {
    const page = pagePath(name)
    this.openTabs = [...this.openTabs, { tab: await open(siteOf(this), DESKTOP, page), width: DESKTOP, page }]
  }
})

When(literal('利用者が、それぞれのページのタイトルにカーソルを合わせる'), async function (this: RequirementsWorld) {
  const results: PageMeasurement[] = []
  for (const { tab, width, page } of this.openTabs) {
    await tab.hover('h1')
    results.push(await measure(tab, width, page))
    this.attach(await tab.screenshot({ fullPage: true, animations: 'disabled' }), 'image/png')
  }
  this.measurements = results
})

Then(literal('どのページでも、ページ全体の水平スクロールが発生しない'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ width, scrollWidth }) => scrollWidth > width), [])
})

Then(literal('どちらの画面でも、どちらのページの右側にも、目次が表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ rightGap }) => rightGap >= 0), [])
})

Then(literal('どちらの画面でも、目次を表示しないページの本文の右側に、余分な空白が表示されない'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ rightGap }) => rightGap > EMPTY_TOLERANCE), [])
})

Then(literal('ヘッダーの内容が、画面の左端から右端まで配置される'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ headerEdges }) => !(Math.max(...headerEdges) <= HEADER_MARGIN)), [])
})

Then(literal('フッターの内容が、画面の中央に配置される'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ footerEdges }) => !(Math.abs(footerEdges[0] - footerEdges[1]) <= CENTER_TOLERANCE)), [])
})

Then(literal('どちらの画面でも、表の外にある段落とリストの幅が、本文の幅の上限を超えない'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ widestText }) => widestText > TEXT_LIMIT), [])
})

Then(literal('どのページの見出しのリンクにも、アイコンが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ headingLinksWithoutIcon }) => headingLinksWithoutIcon > 0), [])
})

Then(literal('どのページの見出しのリンクにも、記号の文字が表示されない'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ headingLinksWithMark }) => headingLinksWithMark > 0), [])
})

Then(literal('どちらのページにも、タイトルのリンクのアイコンが表示されない'), function (this: RequirementsWorld) {
  assert.deepEqual(this.measurements.map(({ titleIcon }) => titleIcon), ['hidden', 'hidden'])
})

Then(literal('どちらのページにも、タイトルのリンクのアイコンが表示される'), function (this: RequirementsWorld) {
  assert.deepEqual(this.measurements.map(({ titleIcon }) => titleIcon), ['visible', 'visible'])
})

Then(literal('フッターに、テストレポートへのリンクが表示される'), function (this: RequirementsWorld) {
  const links = this.measurements.flatMap(({ footerLinks }) => footerLinks)
  assert.ok(links.some(link => link.endsWith(REPORT_PAGE)), `フッターのリンク: ${links.join(' ')}`)
})
