import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { AfterAll, Given, Then, When } from '@cucumber/cucumber'
import type { Page } from 'playwright'

import { browser } from './browser.js'
import { literal, REPO_ROOT, temporaryDirectory } from './world.js'
import type { PageContents, PageMeasurement, RequirementsWorld } from './world.js'

const PROJECT_ROOT = path.join(REPO_ROOT, 'libs/docs-site')
// テーマが右側に目次を表示する幅（xl）より広い 2 つの幅と、スマートフォンの幅
const WIDE = [1440, 1920] as const
const NARROW = 390
const ALL_PAGES = '**/*.html'
const SKIPPED_DIRECTORIES = new Set(['_static', '_sources', '.doctrees'])
// permalink.html は sphinx-needs の転送のページで、テーマの形を持たない
const REDIRECT_PAGE = 'permalink.html'
// 50rem（800 px）に、測定の誤差の 1 px を加えた幅
const TEXT_LIMIT = 801
// ドキュメントサイトに載せる、プラグインと pecot-actions
const RELEASED = ['pecot-actions', 'pecot-coordinator', 'pecot-tools', 'pecot-visual', 'pecot-workflow'] as const

interface Site {
  readonly directory: string
  readonly output: string
  readonly pages: readonly string[]
}

// 側ごとに 1 回だけ作成したサイトと、シナリオが開くサイト
const sites = new Map<string, Site>()
const state: { site?: Site } = {}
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
  writeFileSync(requirements, execFileSync('pnpm', ['exec', 'tsx', 'src/cli.ts', 'requirements'], { cwd: PROJECT_ROOT, encoding: 'utf8' }))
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
function useSite(side: Readonly<Record<string, string>>): void {
  const key = JSON.stringify(side)
  const built = sites.get(key) ?? buildSite(side)
  sites.set(key, built)
  state.site = built
}

export function site(): Site {
  assert.ok(state.site, 'Given の step が実行されていない')
  return state.site
}

AfterAll(() => {
  for (const built of sites.values()) rmSync(built.directory, { recursive: true, force: true })
})

// doc string の行を、サイトのページの一覧にする。`**/*.html` はすべてのページ、`!` で始まる行は除外するページ
function pagesOf(documentString: string): readonly string[] {
  const lines = documentString.split('\n').map(line => line.trim()).filter(line => line !== '')
  const excluded = new Set(lines.filter(line => line.startsWith('!')).map(line => line.slice(1)))
  const included = lines.filter(line => !line.startsWith('!')).flatMap(line => line === ALL_PAGES ? site().pages : line)
  return included.filter(page => !excluded.has(page))
}

export async function open(width: number, page: string): Promise<Page> {
  const chromium = await browser()
  const tab = await chromium.newPage({ viewport: { width, height: 900 } })
  const file = path.join(site().output, page)
  await tab.goto(pathToFileURL(file).href)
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
      brokenHeadingLinks: [...document.querySelectorAll('a.headerlink')]
        .filter(link => link.querySelector('svg') === null || link.textContent.includes('¶')).length,
      titleIcon: icon === null ? 'missing' : getComputedStyle(icon).visibility,
      footerLinks: [...document.querySelectorAll('footer a')].map(link => link.getAttribute('href') ?? ''),
    }
  })
  const contents = await readContents(tab)
  return { width, page, headerEdges, footerEdges, rightGap, contents, ...values }
}

// ページを開いて測定する。isHovered が true なら、タイトルにカーソルを合わせてから測定する
async function visit(world: RequirementsWorld, widths: readonly number[], documentString: string, isHovered = false): Promise<void> {
  const results: PageMeasurement[] = []
  let shot: Buffer | undefined
  for (const width of widths) {
    for (const page of pagesOf(documentString)) {
      const key = `${site().output} ${String(width)} ${page}`
      const cached = isHovered ? undefined : measured.get(key)
      if (cached !== undefined) {
        results.push(cached)
        continue
      }
      const tab = await open(width, page)
      if (isHovered) await tab.hover('h1')
      const result = await measure(tab, width, page)
      shot ??= await tab.screenshot({ fullPage: true, animations: 'disabled' })
      await tab.close()
      if (!isHovered) measured.set(key, result)
      results.push(result)
    }
  }
  if (shot !== undefined) world.attach(shot, 'image/png')
  world.measurements = results
}

// 条件に当てはまる測定を、`幅 <幅> px の <ページ>` の一覧にする
function violations(world: RequirementsWorld, isViolated: (measurement: PageMeasurement) => boolean): readonly string[] {
  assert.notDeepEqual(world.measurements, [], 'When の step が、ページを 1 つも開いていない')
  return world.measurements.filter(measurement => isViolated(measurement)).map(({ width, page }) => `幅 ${String(width)} px の ${page}`)
}

Given(literal('開発版として作成したドキュメントサイトがある'), function () {
  useSite({ PECOT_SITE_SIDE: 'dev' })
})

Given(literal('リリース版として作成したドキュメントサイトがある'), function () {
  useSite({ PECOT_SITE_SIDE: 'release', PECOT_SITE_REPORT_PLUGINS: RELEASED.join(',') })
})

Given(literal('テストレポートに pecot-tools を含まないリリース版として作成したドキュメントサイトがある'), function () {
  useSite({ PECOT_SITE_SIDE: 'release', PECOT_SITE_REPORT_PLUGINS: RELEASED.filter(name => name !== 'pecot-tools').join(',') })
})

Given(literal('プルリクエスト #123 のプレビューとして作成したドキュメントサイトがある'), function () {
  useSite({ PECOT_SITE_SIDE: 'pr', PECOT_SITE_PR: '123' })
})

When(literal('利用者が、幅 1440 px の画面で、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、幅 1440 px の画面で、MCP のツール `issue_check` のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、MCP のツール `issue_check` のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、action `board sync` のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、ワークフロー `pecot-review` のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [1440], documentString)
})

for (const page of ['スキル `w-active` のページ', 'pecot-workflow の「スキル」のページ', 'pecot-visual の「スキル」のページ', 'pecot-workflow のページ', 'pecot-coordinator のページ']) {
  When(literal(`利用者が、${page}を開く`), async function (this: RequirementsWorld, documentString: string) {
    await visit(this, [WIDE[0]], documentString)
  })
}

When(literal('利用者が、pecot-workflow の「ツール」のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [1440], documentString)
})

When(literal('利用者が、pecot-actions の「ワークフロー」のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [1440], documentString)
})

When(literal('利用者が、製品ごとのツールの一覧のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、「開発者向け」のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、リファレンスのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、pecot-tools のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、pecot-workflow の「コネクタ」のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、pecot-tools の「コネクタ」のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、pecot-visual のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、pecot-visual の「ファイル形式」のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、トップページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、幅 390 px の画面で、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [NARROW], documentString)
})

When(literal('利用者が、幅 1440 px と 1920 px の画面で、MCP のツールのページと索引のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, WIDE, documentString)
})

When(literal('利用者が、幅 1440 px と 1920 px の画面で、検索のページを除くすべてのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, WIDE, documentString)
})

When(literal('利用者が、幅 1440 px と 1920 px の画面で、トップページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, WIDE, documentString)
})

When(literal('利用者が、幅 1440 px と 1920 px の画面で、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, WIDE, documentString)
})

When(literal('利用者が、ドキュメントサイトのすべてのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、MCP のツールの一覧のページと MCP のツールのページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

When(literal('利用者が、MCP のツールの一覧のページと MCP のツールのページを開き、タイトルにカーソルを合わせる'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString, true)
})

When(literal('利用者が、製品の共通仕様のページを開く'), async function (this: RequirementsWorld, documentString: string) {
  await visit(this, [WIDE[0]], documentString)
})

Then(literal('どのページでも、ページ全体に水平スクロールが発生しない'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ width, scrollWidth }) => scrollWidth > width), [])
})

Then(literal('どちらの幅でも、どちらのページも、右側に目次を表示する'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ rightGap }) => rightGap >= 0), [])
})

Then(literal('どちらの幅でも、目次を表示しないページの本文の右端が、外枠の右端と一致する'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ rightGap }) => rightGap > 2), [])
})

Then(literal('ヘッダーのロゴとメニューの左右の端が、画面の端から 32 px 以内にある'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ headerEdges }) => !(Math.max(...headerEdges) <= 32)), [])
})

Then(literal('フッターの内容の左の余白と右の余白の差が、2 px 以内になる'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ footerEdges }) => !(Math.abs(footerEdges[0] - footerEdges[1]) <= 2)), [])
})

Then(literal('どちらの幅でも、本文の表の外にある段落とリストの幅が、50rem を超えるページが無い'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ widestText }) => widestText > TEXT_LIMIT), [])
})

Then(literal('見出しのリンクにアイコンが無いページと、`¶` を表示するページが無い'), function (this: RequirementsWorld) {
  assert.deepEqual(violations(this, ({ brokenHeadingLinks }) => brokenHeadingLinks > 0), [])
})

Then(literal('どちらのページも、タイトルのリンクのアイコンを表示しない'), function (this: RequirementsWorld) {
  assert.deepEqual(this.measurements.map(({ titleIcon }) => titleIcon), ['hidden', 'hidden'])
})

Then(literal('どちらのページも、タイトルのリンクのアイコンを表示する'), function (this: RequirementsWorld) {
  assert.deepEqual(this.measurements.map(({ titleIcon }) => titleIcon), ['visible', 'visible'])
})

Then(literal('フッターに、`test-report/index.html` へのリンクがある'), function (this: RequirementsWorld) {
  const links = this.measurements.flatMap(({ footerLinks }) => footerLinks)
  assert.ok(links.some(link => link.endsWith('test-report/index.html')), `フッターのリンク: ${links.join(' ')}`)
})
