// CUJ: MCP クライアントが `node dist/main.js` へ stdio 接続し、次のツールを呼ぶ。
// drawio_export（chromium 取得済みのみ）/ slide_page。slide_convert は数分かかるため含めない。

/* eslint-disable security/detect-non-literal-fs-filename */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Client は mutable なクラス型 */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { Client } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { isChromiumInstalled } from '../../src/infra/playwright/chromium.js'
import { attachFile, attachOutput, readOutput } from '../_helpers/attach.js'
import { AttachingClient } from '../_helpers/attaching-client.js'
import { createFixtureThemeSpec } from '../_helpers/pecotv-e2e-run.js'
import { CLI_DIST, CLI_ROOT, drainStderr, makeTransport } from '../_helpers/mcp-stdio.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { FIXTURE_THEMES } from '../_helpers/theme-fixtures.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, step, thenStepSync, whenStep } from '../_helpers/step.js'

/**
fixture テーマの見せ方の分類 id を、宣言（references/_common.yaml の layout_categories）の並びのまま返す。
slide_create が返す categories の期待結果。
*/
function fixtureCategoryIds(): readonly string[] {
  const common: unknown = parse(readFileSync(path.join(FIXTURE_THEMES, 'with-declaration', 'references', '_common.yaml'), 'utf8'))
  const categories = isRecord(common) ? common['layout_categories'] : undefined
  if (!Array.isArray(categories)) throw new TypeError('_common.yaml に layout_categories が無い')
  return categories.map(entry => (isRecord(entry) ? String(entry['id']) : ''))
}

/**
SDK の request timeout。既定の 60s だと hang したときに it の timeout まで待たされる。
*/
const REQUEST_TIMEOUT_MS = 15_000

/**
runtime_setup は取得済みでも playwright install を 1 回起動するため、他のツールより長く待つ。
*/
const SETUP_TIMEOUT_MS = 90_000

/**
実行ホストが chromium を取得済みか。判定はサーバ本体と同じ実装を使う
(テスト側で基準を書き写すと、本体を直したときに片側だけ古くなる)。
*/
const isChromiumReady = await isChromiumInstalled()

/**
drawio_export は embed.diagrams.net の往復と chromium 2 回の起動を含むため、他のツールより長く待つ。
it の timeout はこれに 30s 足し、子プロセス stderr 付きで落ちる callTool の timeout を先に発火させる。
*/
const DRAWIO_EXPORT_TIMEOUT_MS = 90_000

/**
slide_create は talk-dir の生成、slide_lint は eslint の起動を含むため、他のツールより長く待つ。
*/
const SLIDE_TOOL_TIMEOUT_MS = 30_000

// 警告 0 件で URL を返す既存 fixture。out_path を省略するので、PNG 生成とネットワークのどちらにも触れない。
const MINIMAL_DRAWIO = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'minimal.drawio')
// drawio_export の icons_dir。プラグイン同梱のカタログを渡す (chromium 未取得のケースではガードが先に返るため中身は使われない)。
const ICONS_DIR = path.join(CLI_ROOT, '..', 'assets', 'drawio-icons')

/**
`slide_create` でデッキを作り、応答のレイアウトと分類を取り出す。
*/
async function createDeck(client: Client, talkDirectory: string, themeDirectory: string) {
  const created = await client.callTool(
    { name: 'slide_create', arguments: { project_dir: talkDirectory, theme: createFixtureThemeSpec(themeDirectory) } },
    { timeout: SLIDE_TOOL_TIMEOUT_MS },
  )
  const layoutList = dataOf(created)['layouts']
  if (!Array.isArray(layoutList)) throw new TypeError('slide_create が layouts を返していません')
  // 見せ方の分類も同じ応答に載り、layouts[].category と必ず join できる。
  const categoryList = dataOf(created)['categories']
  if (!Array.isArray(categoryList)) throw new TypeError('slide_create が data.categories を返していません')
  return {
    created,
    layouts: layoutList,
    categories: categoryList,
    categoryIds: categoryList.map(entry => (isRecord(entry) ? entry['id'] : undefined)),
  }
}

/**
全レイアウトを `slide_page` で書き出し、応答と書き出した内容を返す。
MCP の tools/call は直列キューで処理されるため、並列化しても短縮しない。
*/
async function writeAllPages(client: Client, talkDirectory: string, layouts: readonly unknown[]) {
  const pages: { layout: string, entry: Record<string, unknown>, target: string, called: Awaited<ReturnType<Client['callTool']>>, written: string, file: string }[] = []
  for (const entry of layouts) {
    if (!isRecord(entry)) throw new Error('layouts の要素が object ではありません')
    const layout = String(entry['layout'])
    const file = `e2e-${layout}`
    const target = path.join(talkDirectory, 'pages', `${file}.md`)
    const called = await client.callTool(
      { name: 'slide_page', arguments: { layout, dir: talkDirectory, file } },
      { timeout: REQUEST_TIMEOUT_MS },
    )
    pages.push({ layout, entry, target, called, written: readOutput(target), file })
  }
  return pages
}

/**
接続済みクライアントを渡して 1 本のシナリオを動かせ、後片付けまで面倒を見る。
*/
async function withClient(
  scenario: (client: Client, readStderr: () => string) => Promise<void>,
  environmentOverrides: Readonly<Record<string, string>> = {},
): Promise<void> {
  const transport = makeTransport(environmentOverrides)
  const readStderr = drainStderr(transport.stderr)
  const client = new AttachingClient({ name: 'pecotv-e2e-tools', version: '0.0.0' })
  try {
    await step('MCP のサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))
    await scenario(client, readStderr)
  }
  finally {
    await client.close()
    // 子の stderr は判定の失敗メッセージにだけ使うが、落ちた理由の手掛かりなので残す。
    const stderr = readStderr()
    if (stderr !== '') attachOutput('MCP サーバ', undefined, '', stderr)
  }
}

// 引数を Record で受けるのは、client.callTool の戻り型が、structuredContent を持たない応答型との union だから。
// これは src/mcp/tests 側と同じ扱い。
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function dataOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return structuredOf(result)
}

const workDirectory = useTemporaryDirectory('pecotv-test-e2e-', { hook: 'all' })

beforeAll(() => {
  if (!existsSync(CLI_DIST)) {
    throw new Error(`cli dist が存在しません: ${CLI_DIST}\n先に \`pnpm build\` を実行してください`)
  }
})

afterAll(() => {
  if (workDirectory() !== '') rmSync(workDirectory(), { recursive: true, force: true })
})

describe('MCP のツール (stdio)', () => {
  it.skipIf(!isChromiumReady)('`drawio_export` を `out_path` つきで呼ぶと、SVG と同じ名前の PDF のパスを返す', async () => {
    await explains('`drawio_export` ツールのテストです。実際の Chromium で `out_path` を指定して呼んだ場合に、SVG と兄弟の PDF を書き出し、結果に両方のパスと `pdfFailed: false` を含めることを確認します。')
    const outPath = workDirectory('export-ok', 'diagram.drawio.svg')
    const pdfPath = workDirectory('export-ok', 'diagram.drawio.pdf')

    await withClient(async (client, readStderr) => {
      const input = givenStepSync('callTool に渡す入力がある', () => [{ name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR, out_path: outPath } }, { timeout: DRAWIO_EXPORT_TIMEOUT_MS }] satisfies Parameters<typeof client.callTool>)
      const called = await whenStep('実 Chromium で drawio_export を呼ぶ', async () => await client.callTool(...input))
      await attachFile('書き出した SVG', outPath)
      await attachFile('書き出した PDF', pdfPath)

      thenStepSync('エラーなく drawio.export.done を返し、SVG と PDF のパスが出力先と一致して pdfFailed が false になる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(called)).toMatchObject({
          event: 'drawio.export.done',
          file: outPath,
          pdf: pdfPath,
          pdfFailed: false,
        })
      })
      thenStepSync('SVG が書き出され、PDF は %PDF- で始まる', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(readFileSync(pdfPath).subarray(0, 5).toString('latin1')).toBe('%PDF-')
      })
    })
  }, DRAWIO_EXPORT_TIMEOUT_MS + 30_000)

  it.skipIf(!isChromiumReady)('`drawio_export` は PDF の生成に失敗しても、SVG を返して警告を添える', async () => {
    await explains('`drawio_export` ツールの PDF の生成に失敗した場合のテストです。PDF の生成を強制的に失敗させた場合に、エラーにはせず、SVG を書き出し、`pdfFailed: true` と警告 1 件を返すことを確認します。')
    const outPath = workDirectory('export-degrade', 'diagram.drawio.svg')
    const pdfPath = workDirectory('export-degrade', 'diagram.drawio.pdf')

    await withClient(async (client, readStderr) => {
      const input = givenStepSync('callTool に渡す入力がある', () => [{ name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR, out_path: outPath } }, { timeout: DRAWIO_EXPORT_TIMEOUT_MS }] satisfies Parameters<typeof client.callTool>)
      const called = await whenStep('PDF の生成を失敗させて drawio_export を呼ぶ', async () => await client.callTool(...input))
      await attachFile('書き出した SVG', outPath)

      thenStepSync('エラーにならず pdfFailed と警告が返った', () => {
        // 警告ありでも SVG は書けているので isError を立てない。
        // 失敗の理由（SVG export の時間切れ等）は ToolResult の本文に出るため、子プロセスの stderr と並べて残す。
        expect(called.isError, `ToolResult: ${JSON.stringify(called).slice(0, 2000)}\n子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(structuredOf(called)).not.toHaveProperty('kind')
        expect(dataOf(called)).toMatchObject({
          event: 'drawio.export.done',
          file: outPath,
          // eslint-disable-next-line unicorn/no-null -- JSON の契約が `pdf: null`
          pdf: null,
          pdfFailed: true,
          warnings: [expect.stringContaining('PDF export failed')],
        })
        expect(structuredOf(called)).not.toHaveProperty('stderr')
      })
      thenStepSync('SVG だけが残った', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(existsSync(pdfPath)).toBe(false)
      })
    }, { PECOTV_FORCE_PDF_FAIL: '1' })
  }, DRAWIO_EXPORT_TIMEOUT_MS + 30_000)

  it('`slide_create` が返すレイアウトは、宣言した分類の順に並び、同じ分類では stable が deprecated より先に来る', async () => {
    // 群化順も実プロセス経由で押さえる。スキル指示文は「分類を決めてから、その分類のレイアウトを数える」と書いており、並びが崩れると数える範囲がずれる。
    await explains('`slide_create` ツールのテストです。実プロセスで作った talk-dir の応答に、宣言どおりの分類の id と、いずれかの分類に属するレイアウトが載ることを確認します。レイアウトが分類の順に並び、同一分類の中で stable が deprecated に先行することも確認します。')
    const talkDirectory = workDirectory('order-talk')

    await withClient(async (client, readStderr) => {
      const themeDirectory = givenStepSync('fixture テーマの置き場がある', () => workDirectory('order-theme'))
      const deck = await whenStep('slide_create でデッキを作る', async () =>
        await createDeck(client, talkDirectory, themeDirectory))

      thenStepSync('slide_create が成功し、分類の id が宣言どおりで、各レイアウトがいずれかの分類に属する', () => {
        expect(deck.created.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(deck.layouts.length).toBeGreaterThan(0)
        expect(deck.categoryIds).toEqual(fixtureCategoryIds())
        for (const entry of deck.layouts) {
          if (!isRecord(entry)) throw new Error('layouts の要素が object ではありません')
          expect(deck.categoryIds).toContain(entry['category'])
        }
      })
      thenStepSync('レイアウトが分類の順に並び、同じ分類で stable が deprecated より先に来る', () => {
        const ranks = deck.layouts.map(entry => deck.categoryIds.indexOf(isRecord(entry) ? entry['category'] : undefined))
        expect(ranks).toEqual(ranks.toSorted((a, b) => a - b))

        const deprecatedSeen = new Set<string>()
        const stableAfterDeprecated: string[] = []
        for (const entry of deck.layouts) {
          if (!isRecord(entry)) throw new Error('layouts の要素が object ではありません')
          const category = String(entry['category'])
          if (entry['deprecated'] === true) deprecatedSeen.add(category)
          else if (deprecatedSeen.has(category)) stableAfterDeprecated.push(String(entry['layout']))
        }
        expect(stableAfterDeprecated).toEqual([])
      })
    })
  }, 120_000)

  it('`slide_page` は、talk-dir のレイアウトの一覧に含まれるすべてのレイアウトのページを実際のファイルに書き出す', async () => {
    await explains('`slide_page` ツールのテストです。全レイアウトを順に指定した場合に、各ページを分類と deprecated を含む結果で書き出し、書き出した内容が frontmatter で始まり終わり、指定したレイアウトを含むことを確認します。')
    const talkDirectory = workDirectory('page-talk')

    await withClient(async (client, readStderr) => {
      const deck = await givenStep('slide_create で作ったデッキのレイアウトがある', async () =>
        await createDeck(client, talkDirectory, workDirectory('page-theme')))
      const pages = await whenStep('全レイアウトを slide_page で書き出す', async () =>
        await writeAllPages(client, talkDirectory, deck.layouts))

      thenStepSync('全レイアウトのページが、分類と deprecated を含む結果で、frontmatter つきの内容で書き出される', () => {
        expect(pages.length).toBe(deck.layouts.length)
        for (const { layout, entry, target, called, written } of pages) {
          expect(called.isError, `${layout}: ${readStderr()}`).toBeUndefined()
          expect(dataOf(called), `layout: ${layout}`).toMatchObject({
            event: 'slide.page.done',
            layout,
            category: entry['category'],
            deprecated: entry['deprecated'],
            path: target,
          })
          expect(written.startsWith('---\n'), `layout: ${layout}`).toBe(true)
          expect(written.endsWith('---\n'), `layout: ${layout}`).toBe(true)
          expect(written, `layout: ${layout}`).toContain(`layout: ${layout}`)
        }
      })
    })
  }, 120_000)

  it('`slide_page` に存在しないレイアウトを指定すると、`unknown-layout` で失敗し、ページを作らない', async () => {
    await explains('`slide_page` ツールのテストです。存在しないレイアウトを指定した場合に、選択可能なレイアウトと分類の一覧つきで `unknown-layout` として失敗し、ページを作らないことを確認します。')
    const talkDirectory = workDirectory('unknown-talk')

    await withClient(async (client) => {
      const deck = await givenStep('slide_create で作ったデッキがある', async () =>
        await createDeck(client, talkDirectory, workDirectory('unknown-theme')))
      const unknown = await whenStep('存在しないレイアウトで slide_page を呼ぶ', async () =>
        await client.callTool(
          { name: 'slide_page', arguments: { layout: 'no-such-layout', dir: talkDirectory, file: 'e2e-unknown' } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      thenStepSync('unknown-layout で失敗し、レイアウトと分類の一覧を返し、ページを作らない', () => {
        expect(unknown.isError).toBe(true)
        expect(dataOf(unknown)['kind']).toBe('unknown-layout')
        expect(dataOf(unknown)['layouts']).toHaveLength(deck.layouts.length)
        expect(dataOf(unknown)['categories']).toHaveLength(deck.categories.length)
        expect(existsSync(path.join(talkDirectory, 'pages', 'e2e-unknown.md'))).toBe(false)
      })
    })
  }, 120_000)

  it('`slide_page` で既存のページを `force` なしで指定すると、`file-exists` で失敗し、既存のページを変えない', async () => {
    await explains('`slide_page` ツールのテストです。書き出し済みのページを `force` なしで別のレイアウトを指定した場合に、`file-exists` として失敗し、既存のページの内容が変わらないことを確認します。')
    const talkDirectory = workDirectory('refuse-talk')
    const existing = path.join(talkDirectory, 'pages', 'e2e-cover.md')

    await withClient(async (client) => {
      await givenStep('cover のページを書き出したデッキがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('refuse-theme'))
        await client.callTool(
          { name: 'slide_page', arguments: { layout: 'cover', dir: talkDirectory, file: 'e2e-cover' } },
          { timeout: REQUEST_TIMEOUT_MS },
        )
      })
      const refused = await whenStep('既存のページへ force なしで slide_page を呼ぶ', async () =>
        await client.callTool(
          { name: 'slide_page', arguments: { layout: 'section', dir: talkDirectory, file: 'e2e-cover' } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      thenStepSync('file-exists で失敗し、既存のページは cover のままになる', () => {
        expect(refused.isError).toBe(true)
        expect(dataOf(refused)['kind']).toBe('file-exists')
        expect(readOutput(existing)).toContain('layout: cover')
      })
    })
  }, 120_000)

  it('`slide_page` で既存のページを `force: true` で指定すると、上書きする', async () => {
    await explains('`slide_page` ツールのテストです。書き出し済みのページを `force: true` で別のレイアウトを指定したとき、エラーにならず、ページの内容がそのレイアウトへ上書きされることを確認します。')
    const talkDirectory = workDirectory('overwrite-talk')
    const existing = path.join(talkDirectory, 'pages', 'e2e-cover.md')

    await withClient(async (client) => {
      await givenStep('cover のページを書き出したデッキがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('overwrite-theme'))
        await client.callTool(
          { name: 'slide_page', arguments: { layout: 'cover', dir: talkDirectory, file: 'e2e-cover' } },
          { timeout: REQUEST_TIMEOUT_MS },
        )
      })
      const overwritten = await whenStep('既存のページへ force: true で slide_page を呼ぶ', async () =>
        await client.callTool(
          { name: 'slide_page', arguments: { layout: 'section', dir: talkDirectory, file: 'e2e-cover', force: true } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      thenStepSync('エラーにならず、ページが section のレイアウトに上書きされる', () => {
        expect(overwritten.isError).toBeUndefined()
        expect(readOutput(existing)).toContain('layout: section')
      })
    })
  }, 120_000)

  it('`slide_page` で書き出した全ページを `slides.md` に登録したデッキは、`slide_lint` の違反がない', async () => {
    // examples から取った雛形がそのままで lint クリーンであることは、slide_page が「貼れば書き始められる形」を返す前提そのもの。
    await explains('`slide_page` と `slide_lint` のテストです。全レイアウトのページを書き出して `slides.md` に登録したデッキを lint した場合に、違反が無いことを確認します。')
    const talkDirectory = workDirectory('lint-talk')

    await withClient(async (client, readStderr) => {
      await givenStep('全レイアウトのページを書き出し、slides.md に登録したデッキがある', async () => {
        const deck = await createDeck(client, talkDirectory, workDirectory('lint-theme'))
        const pages = await writeAllPages(client, talkDirectory, deck.layouts)
        const slidesPath = path.join(talkDirectory, 'slides.md')
        const entries = pages.map(page => `\n---\nsrc: ./pages/${page.file}.md\n---\n`).join('')
        writeFileSync(slidesPath, `${readFileSync(slidesPath, 'utf8')}${entries}`, 'utf8')
      })
      const linted = await whenStep('登録したデッキを slide_lint にかける', async () =>
        await client.callTool(
          { name: 'slide_lint', arguments: { dir: talkDirectory } },
          { timeout: SLIDE_TOOL_TIMEOUT_MS },
        ))

      thenStepSync('lint が完了し、違反が無い', () => {
        expect(linted.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const lintData = dataOf(linted)
        expect(lintData['violations'], `lint 違反: ${JSON.stringify(lintData['violations'])}`).toEqual([])
        expect(lintData['event']).toBe('slide.lint.done')
      })
    })
  }, 120_000)

  it.skipIf(!isChromiumReady)('`runtime_setup` は、Chromium が取得済みならダウンロードせずに成功を返す', async () => {
    // runtime_setup が dist に含まれ、引数なしで通ることを見る。取得済みでも `playwright install chromium` を実行し、未取得ホストでは 120MB を実ダウンロードする。そのため skip する（bootstrap CUJ 13 が持つ）。
    // browsers root は上書きしない（上書きすると必ず実ダウンロードになる）。
    await explains('`runtime_setup` ツールのテストです。Chromium が取得済みの場合に、`setup.skipped` を返し、ランタイムと Chromium のどちらもダウンロードしないことを確認します。')
    await withClient(async (client, readStderr) => {
      const input = givenStepSync('callTool に渡す入力がある', () => [{ name: 'runtime_setup', arguments: {} }, { timeout: SETUP_TIMEOUT_MS }] satisfies Parameters<typeof client.callTool>)
      const called = await whenStep('取得済みの環境で runtime_setup を呼ぶ', async () => await client.callTool(...input))

      thenStepSync('ダウンロードせずに skipped を返した', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(called)).toMatchObject({
          event: 'setup.skipped',
          runtime: { installed: true, downloaded: false },
          chromium: { installed: true, downloaded: false },
        })
      })
    })
  }, 120_000)
})
