import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { attachContent } from '../../src/vitest/attach.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../src/vitest/step.js'
import { explains } from '../../src/vitest/explains.js'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '../..')
// テーマの右の欄が出る幅（xl）より広い 2 つと、スマートフォンの幅。
const WIDE = [1440, 1920] as const
const NARROW = 390
// テーマのテンプレートが出すページで、:notoc: を付けられない。
const NO_NOTOC = new Set(['search.html'])
const TOOL_LIST = 'reference/tools/pecot-workflow-tools.html'
const TOOL_PAGE = '_generated/pecot-workflow/board_check.html'
// 製品の要件（pecot-tools の .feature の @req の Rule）を「機能要件」の表に持つページ
const REQUIREMENT_PAGE = 'reference/tools/pecot-tools-common.html'
const SKIPPED_DIRECTORIES = new Set(['_static', '_sources', '.doctrees'])

interface Site {
  readonly directory: string
  readonly output: string
  readonly pages: readonly string[]
  readonly browser: Browser
}

const state: { site?: Site } = {}

function site(): Site {
  if (state.site === undefined) throw new Error('サイトをビルドしていない')
  return state.site
}

function htmlPages(directory: string, prefix: string): string[] {
  const pages: string[] = []
  const entries = readdirSync(directory, { withFileTypes: true })
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name)) {
      pages.push(...htmlPages(path.join(directory, entry.name), relative))
    }
    else if (entry.isFile() && entry.name.endsWith('.html')) {
      pages.push(relative)
    }
  }
  return pages
}

beforeAll(async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'interface-spec-site-'))
  // 開発版で作り、版の知らせとテストレポートへのリンクが入ったページを測る。
  const environment = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('PECOT_SITE_'))),
    PECOT_SITE_SIDE: 'dev',
  }
  // docs の target と同じく、要件の JSON を作ってからビルドする。
  const requirements = path.join(directory, 'requirements.json')
  writeFileSync(requirements, execFileSync('pnpm', ['exec', 'tsx', 'src/cli.ts', 'requirements'], { cwd: PROJECT_ROOT, encoding: 'utf8' }))
  const output = path.join(directory, 'site')
  execFileSync('uv', ['run', '--locked', '--project', 'docs', 'sphinx-build', '-W', '-q', '-D', `iface_requirements=${requirements}`, '-b', 'html', 'docs', output], {
    cwd: PROJECT_ROOT,
    env: environment,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  // permalink.html は sphinx-needs の転送のページで、テーマの形を持たない。
  const pages = htmlPages(output, '').filter(page => page !== 'permalink.html').toSorted((a, b) => a.localeCompare(b))
  state.site = { directory, output, pages, browser: await chromium.launch() }
})

afterAll(async () => {
  if (state.site === undefined) return
  await state.site.browser.close()
  rmSync(state.site.directory, { recursive: true, force: true })
})

async function open(width: number, page: string): Promise<Page> {
  const tab = await site().browser.newPage({ viewport: { width, height: 900 } })
  const file = path.join(site().output, page)
  await tab.goto(pathToFileURL(file).href)
  return tab
}

function shotName(width: number, page: string): string {
  return `幅 ${String(width)} px の ${page}`
}

async function screenshot(tab: Page): Promise<Buffer> {
  return tab.screenshot({ fullPage: true, animations: 'disabled' })
}

// shot を渡すと、閉じる前に測った画面を撮って、その名前で添付する。
async function closeTab(tab: Page, shot?: string): Promise<void> {
  if (shot !== undefined) await attachContent(shot, await screenshot(tab), '.png')
  await tab.close()
}

// 題のリンクのアイコンの visibility を返す。アイコンが無ければ missing を返す。
async function headerIconVisibility(tab: Page): Promise<string> {
  return tab.evaluate(() => {
    const icon = document.querySelector('h1 a.headerlink > svg')
    return icon === null ? 'missing' : getComputedStyle(icon).visibility
  })
}

interface Shot {
  readonly page: string
  readonly png: Buffer
  readonly isViolated: boolean
}

// 全ページを回すケースの 1 枚。違反した最初のページを、無ければ index.html を、測った tab から撮る。
async function keepShot(shot: Shot | undefined, tab: Page, page: string, isViolated: boolean): Promise<Shot | undefined> {
  const isKept = shot?.isViolated === true || (!isViolated && page !== 'index.html')
  return isKept ? shot : { page, png: await screenshot(tab), isViolated }
}

async function attachShot(width: number, shot: Shot | undefined): Promise<void> {
  if (shot !== undefined) await attachContent(shotName(width, shot.page), shot.png, '.png')
}

// 目次の無いページは、本文の右端から本文の外枠の内側の右端までの空き（px）。目次のあるページは、欄の幅を負の値で返す。
async function gapOf(tab: Page): Promise<number> {
  return tab.evaluate(() => {
    const sidebar = document.querySelector('#right-sidebar')
    if (sidebar !== null) return -sidebar.getBoundingClientRect().width
    const content = document.querySelector('#content')
    const frame = document.querySelector('main')?.parentElement
    if (content === null || frame === undefined || frame === null) return Infinity
    const inner = frame.getBoundingClientRect().right - Number(getComputedStyle(frame).paddingRight.replace('px', ''))
    return Math.round(inner - content.getBoundingClientRect().right)
  })
}

async function rightGap(width: number, page: string, shot?: string): Promise<number> {
  const tab = await open(width, page)
  const gap = await gapOf(tab)
  await closeTab(tab, shot)
  return gap
}

describe('公開サイトの見た目', () => {
  it('開発版でビルドしたサイトは、フッターと機能要件の表に、テストレポートへのリンクを含む', async () => {
    await explains('開発版でビルドした公開サイトの表示のテストです。要件のある製品の共通仕様のページを開いた場合に、フッターと機能要件の表に、テストレポートへのリンクと、要件の ID で絞り込むリンクが含まれることを確認します。')
    givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site())
    const hrefs = await whenStep('製品の共通仕様のページを開き、フッターと機能要件の表のリンクを集める', async () => {
      const tab = await open(WIDE[0], REQUIREMENT_PAGE)
      const found = await tab.evaluate(() => [...document.querySelectorAll('footer a, table.iface-requirements a')]
        .map(link => link.getAttribute('href') ?? ''))
      await closeTab(tab)
      return found
    })
    thenStepSync('テストレポートへのリンクと、要件の ID で絞り込むリンクを含む', () => {
      expect(hrefs).toContain('../../test-report/index.html')
      expect(hrefs.filter(href => href.startsWith('../../test-report/index.html?tags=%40req-'))).not.toEqual([])
    })
  })

  it.for(WIDE)('幅 %s px で、目次がないページは、本文が外枠の右端まで広がり、空欄を残さない', async (width) => {
    await explains(`開発版でビルドした公開サイトの表示のテストです。幅 ${String(width)} px で全ページを開いた場合に、目次がないページの本文が外枠の右端まで広がり、右側に空欄が残らないことを確認します。`)
    const pages = givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site().pages.filter(page => !NO_NOTOC.has(page)))
    const gaps = await whenStep('各ページを開いて本文の右の余白を測り、画面を添付する', async () => {
      const measured: Record<string, number> = {}
      let shot: Shot | undefined
      for (const page of pages) {
        const tab = await open(width, page)
        const gap = await gapOf(tab)
        shot = await keepShot(shot, tab, page, gap > 2)
        await closeTab(tab)
        if (gap > 2) measured[page] = gap
      }
      await attachShot(width, shot)
      return measured
    })
    thenStepSync('右に空欄の残るページが無い', () => {
      expect(gaps).toEqual({})
    })
  })

  it.for(WIDE)('幅 %s px で、見出しが 2 段以上あるページは、右に目次を表示する', async (width) => {
    await explains(`開発版でビルドした公開サイトの表示のテストです。幅 ${String(width)} px で、見出しが 2 段以上あるページを開いた場合に、右側に目次の欄が表示されることを確認します。`)
    givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site())
    const gaps = await whenStep('見出しが 2 段以上あるページを開き、右の余白を測る', async () => {
      const measured: Record<string, number> = {}
      for (const page of [TOOL_PAGE, 'genindex.html']) {
        measured[page] = await rightGap(width, page, page === TOOL_PAGE ? shotName(width, page) : undefined)
      }
      return measured
    })
    thenStepSync('どのページも右に目次の欄を表示する', () => {
      expect(Object.values(gaps).every(gap => gap < 0)).toBe(true)
    })
  })

  it.for(WIDE)('幅 %s px で、段落と箇条書きの 1 行は 50rem を超えない', async (width) => {
    await explains(`開発版でビルドした公開サイトの表示のテストです。幅 ${String(width)} px で全ページを開いた場合に、表の外にある段落と箇条書きの幅が、50rem（800 px）を超えないことを確認します。`)
    const pages = givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site().pages)
    const widths = await whenStep('各ページを開いて段落と箇条書きの幅を測り、画面を添付する', async () => {
      const measured: Record<string, number> = {}
      let shot: Shot | undefined
      for (const page of pages) {
        const tab = await open(width, page)
        const widest = await tab.evaluate(() => Math.max(0, ...[...document.querySelectorAll('#content p, #content li')]
          .filter(element => element.closest('table') === null)
          .map(element => element.getBoundingClientRect().width)))
        shot = await keepShot(shot, tab, page, widest > 800 + 1)
        await closeTab(tab)
        if (widest > 800 + 1) measured[page] = Math.round(widest)
      }
      await attachShot(width, shot)
      return measured
    })
    thenStepSync('50rem を超える行のあるページが無い', () => {
      expect(widths).toEqual({})
    })
  })

  it.for(WIDE)('幅 %s px で、ヘッダーは画面の幅いっぱいに広がり、フッターの中身は真ん中に寄る', async (width) => {
    await explains(`開発版でビルドした公開サイトの表示のテストです。幅 ${String(width)} px でトップページを開いた場合に、ヘッダーの内容が画面の左端から 32 px 以内まで広がり、フッターの内容が左右の余白の等しい真ん中に寄ることを確認します。`)
    givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site())
    const header = 'header .container:not(.pecot-site-row) a, header .container:not(.pecot-site-row) button'
    const [headerEdges, footerEdges] = await whenStep('トップページを開き、ヘッダーとフッターの中身の端を測る', async () => {
      const tab = await open(width, 'index.html')
      const edges = await tab.evaluate(selectors => selectors.map((selector): [number, number] => {
        const boxes = [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).filter(box => box.width > 0)
        return [Math.min(...boxes.map(box => box.left)), innerWidth - Math.max(...boxes.map(box => box.right))]
      }), [header, 'footer a, footer span'] as const)
      await closeTab(tab, shotName(width, 'index.html'))
      return edges
    })
    thenStepSync('ヘッダーの中身が画面の端から 32 px 以内まで広がる', () => {
      expect(Math.max(...headerEdges ?? [Infinity])).toBeLessThanOrEqual(32)
    })
    const [left, right] = footerEdges ?? [0, Infinity]
    thenStepSync('フッターの中身が左右の余白の等しい真ん中に寄る', () => {
      expect(Math.abs(left - right)).toBeLessThanOrEqual(2)
    })
  })

  it('見出しのリンクは、テーマのアイコンで表示し、文字の ¶ を表示しない', async () => {
    await explains('開発版でビルドした公開サイトの表示のテストです。全ページを開いた場合に、見出しのリンクがテーマの SVG アイコンで表示され、文字の `¶` を含まないことを確認します。')
    const pages = givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site().pages)
    const broken = await whenStep('各ページを開いて見出しのリンクを調べ、画面を添付する', async () => {
      const found: Record<string, number> = {}
      let shot: Shot | undefined
      for (const page of pages) {
        const tab = await open(WIDE[0], page)
        const count = await tab.evaluate(() => [...document.querySelectorAll('a.headerlink')]
          .filter(link => link.querySelector('svg') === null || link.textContent.includes('¶')).length)
        shot = await keepShot(shot, tab, page, count > 0)
        await closeTab(tab)
        if (count > 0) found[page] = count
      }
      await attachShot(WIDE[0], shot)
      return found
    })
    thenStepSync('アイコンが無いか ¶ を含むリンクのあるページが無い', () => {
      expect(broken).toEqual({})
    })
  })

  it.for([TOOL_LIST, TOOL_PAGE])('%s の題のリンクのアイコンは、カーソルを当てる前は非表示になる', async (page) => {
    await explains(`開発版でビルドした公開サイトの表示のテストです。\`${page}\` を開いた場合に、題のリンクのアイコンが、カーソルを当てる前は非表示であることを確認します。`)
    const tab = await givenStep('開発版でビルドしたサイトのページを、起動したブラウザで開いてある', () => open(WIDE[0], page))
    const visibility = await whenStep('題のリンクのアイコンの可視を調べる', async () => {
      const found = await headerIconVisibility(tab)
      await closeTab(tab, shotName(WIDE[0], page))
      return found
    })
    thenStepSync('非表示になる', () => {
      expect(visibility).toBe('hidden')
    })
  })

  it.for([TOOL_LIST, TOOL_PAGE])('%s の題のリンクのアイコンは、題にカーソルを当てると表示される', async (page) => {
    await explains(`開発版でビルドした公開サイトの表示のテストです。\`${page}\` を開いた場合に、題のリンクのアイコンが、題にカーソルを当てると表示されることを確認します。`)
    const tab = await givenStep('開発版でビルドしたサイトのページを、起動したブラウザで開いてある', () => open(WIDE[0], page))
    const visibility = await whenStep('題にカーソルを当てて、リンクのアイコンの可視を調べる', async () => {
      await tab.hover('h1')
      const found = await headerIconVisibility(tab)
      await closeTab(tab, shotName(WIDE[0], page))
      return found
    })
    thenStepSync('表示される', () => {
      expect(visibility).toBe('visible')
    })
  })

  it('幅 390 px で、どのページも横にはみ出さない', async () => {
    await explains('開発版でビルドした公開サイトの表示のテストです。スマートフォンの幅（390 px）で全ページを開いた場合に、どのページも横にはみ出さない（横スクロールが発生しない）ことを確認します。')
    const pages = givenStepSync('開発版でビルドしたサイトと、起動したブラウザがある', () => site().pages)
    const overflows = await whenStep('各ページを開いて横の幅を測り、画面を添付する', async () => {
      const measured: Record<string, number> = {}
      let shot: Shot | undefined
      for (const page of pages) {
        const tab = await open(NARROW, page)
        const scrollWidth = await tab.evaluate(() => document.documentElement.scrollWidth)
        shot = await keepShot(shot, tab, page, scrollWidth > NARROW)
        await closeTab(tab)
        if (scrollWidth > NARROW) measured[page] = scrollWidth
      }
      await attachShot(NARROW, shot)
      return measured
    })
    thenStepSync('横にはみ出すページが無い', () => {
      expect(overflows).toEqual({})
    })
  })
})
