// CUJ: MCP クライアントが `node dist/main.js` へ stdio 接続し、次のツールを呼ぶ。
// drawio_create / drawio_export（chromium 取得済みのみ）/ evidence_create / slide_dev / slide_page。slide_convert は数分かかるため含めない。
// slide_dev の子プロセスの起動・ポートの占有と解放・孤児を残さないことは、deps 注入では観測できない。

/* eslint-disable security/detect-non-literal-fs-filename */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- Client は mutable なクラス型 */
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { connect, createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Client } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

import { isChromiumInstalled } from '../../src/infra/playwright/chromium.js'
import { attachFile, attachOutput, readOutput } from '../_helpers/attach.js'
import { AttachingClient } from '../_helpers/attaching-client.js'
import { allTools } from '../../src/mcp/tools/index.js'
import { createFixtureThemeSpec } from '../_helpers/pecotv-e2e-run.js'
import { buildPng } from '../_helpers/image-fixture.js'
import { CLI_DIST, CLI_ROOT, drainStderr, isReaped, makeTransport } from '../_helpers/mcp-stdio.js'
import { compareStrings } from '../../src/domain/_shared/compare-strings.js'
import { ignoreRejection } from '../../src/domain/_shared/ignore-rejection.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { FIXTURE_THEMES } from '../_helpers/theme-fixtures.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, step, stepSync, thenStep, thenStepSync, whenStep } from '../_helpers/step.js'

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
slide_dev は talk-dir 生成と vite の初回起動を含むため、他のツールより長く待つ。
*/
const DEV_SERVER_TIMEOUT_MS = 30_000

/**
ポートの解放を待つ上限 (計測では SIGTERM から約 100ms で解放される)。
*/
const PORT_RELEASE_TIMEOUT_MS = 15_000

/**
登録したツール数 (内訳の検証は src/mcp/tests/contract.test.ts が持つ)。
*/
const EXPECTED_TOOL_COUNT = allTools().length

/**
127.0.0.1 の該当ポートに TCP で繋がるか。dev サーバの生存・解放の観測に使う。
*/
async function isPortListening(port: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' })
    const settle = (isListening: boolean): void => {
      socket.destroy()
      resolve(isListening)
    }
    socket.setTimeout(1000)
    socket.on('connect', () => {
      settle(true)
    })
    socket.on('timeout', () => {
      settle(false)
    })
    socket.on('error', () => {
      settle(false)
    })
  })
}

/**
slide_dev へ渡す空きポートを OS に選ばせる（既定の 3030〜3034 は、開発機の実プレビューと取り合うと合否が環境で変わるため使わない）。
*/
async function findFreePort(): Promise<number> {
  const server: Server = createServer()
  try {
    await new Promise<void>((resolve, reject) => {
      server.on('error', reject)
      server.listen(0, '0.0.0.0', resolve)
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('空きポートを特定できませんでした')
    return address.port
  }
  finally {
    // close のコールバックはエラーを無視する: ポート番号は listen の時点で既に得ており、
    // close の失敗で結果は変わらない。
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    })
  }
}

/**
ポートが LISTEN でなくなるまで待つ（kill は非同期）。解放直後に別 worker が同じ番号を掴むと偽陰性になり得る（確率は極めて低い。flake ならここを疑う）。
*/
/**
ポートが解放されるまで待ち、解放されたかを返す。
*/
async function isPortReleasedAfterWait(port: number): Promise<boolean> {
  try {
    await vi.waitFor(async () => {
      if (await isPortListening(port)) throw new Error(`ポート ${String(port)} が解放されていない`)
    }, { timeout: PORT_RELEASE_TIMEOUT_MS, interval: 100 })
    return true
  }
  catch {
    return false
  }
}

async function expectPortReleased(port: number): Promise<void> {
  await vi.waitFor(async () => {
    expect(await isPortListening(port), `ポート ${String(port)} が解放されていない`).toBe(false)
  }, { timeout: PORT_RELEASE_TIMEOUT_MS, interval: 100 })
}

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
    { timeout: DEV_SERVER_TIMEOUT_MS },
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
  it('`tools/list` が登録した件数のツールを、説明と入力のスキーマつきで返す', async () => {
    await explains('`pecotv mcp` のツールの一覧のテストです。`tools/list` を呼んだ場合に、登録した件数のツールを返し、各ツールが空でない説明と、型が `object` の入力のスキーマを持つことを確認します。')
    await withClient(async (client, readStderr) => {
      const input = givenStepSync('listTools に渡す入力がある', () => [undefined, { timeout: REQUEST_TIMEOUT_MS }] satisfies Parameters<typeof client.listTools>)
      const listed = await whenStep('登録されたツールを一覧する', async () => await client.listTools(...input))

      thenStepSync('ツールの件数が期待する数で、slide_page と slide_theme が含まれる', () => {
        expect(listed.tools, `子プロセス stderr: ${readStderr()}`).toHaveLength(EXPECTED_TOOL_COUNT)
        // 件数だけだと「別のツールと入れ替わった」を見逃すため、dist に載ったことを名前でも見る。
        expect(listed.tools.map(tool => tool.name)).toContain('slide_page')
        expect(listed.tools.map(tool => tool.name)).toContain('slide_theme')
      })
      thenStepSync('どのツールも、空でない説明と object 型の入力スキーマを持つ', () => {
        for (const tool of listed.tools) {
          expect(tool.description, `${tool.name} の description`).toEqual(expect.any(String))
          expect(tool.description).not.toBe('')
          expect(tool.inputSchema.type).toBe('object')
        }
      })
    })
  }, 60_000)

  it('`drawio_create` を `out_path` なしで呼ぶと、URL を返す', async () => {
    await explains('`drawio_create` ツールのテストです。`out_path` を省略した場合に、`drawio.url.done` として URL と既定のテーマ情報を返し、URL が `https://` で始まることを確認します。')
    await withClient(async (client, readStderr) => {
      const input = givenStepSync('out_path なしの入力がある', () => ({ input_path: MINIMAL_DRAWIO }))
      const called = await whenStep('out_path なしで drawio_create を呼ぶ', async () =>
        await client.callTool({ name: 'drawio_create', arguments: input }, { timeout: REQUEST_TIMEOUT_MS }))

      thenStepSync('event・theme・url の 3 キーだけを返し、url が https:// で始まる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const data = dataOf(called)
        // out_path を省略した分岐の data は、event / theme / url の 3 キーだけ。
        expect(Object.keys(data).toSorted(compareStrings)).toEqual(['event', 'theme', 'url'])
        expect(data['theme']).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
        expect(data['event']).toBe('drawio.url.done')
        expect(data['url']).toEqual(expect.stringContaining('https://'))
      })
    })
  }, 60_000)

  it('`drawio_create` を `out_path` つきで呼ぶと、表示用の HTML を実際のファイルに書き出す', async () => {
    // 利用者が実際に踏む経路（v-drawio スキルが out_path を必須にしている）。dist 経由のサーバが HTML を残すかは、ここでしか見られない。png: false なので Chromium は使わない。
    await explains('`drawio_create` ツールのテストです。`out_path` と `png: false` を指定した場合に、表示用の HTML を `out_path` へ書き出し、draw.io の URL へ移動する内容を含むことを確認します。')
    const outPath = workDirectory('diagram.drawio.html')

    await withClient(async (client, readStderr) => {
      const input = givenStepSync('out_path と png: false の入力がある', () => ({ input_path: MINIMAL_DRAWIO, out_path: outPath, png: false }))
      const called = await whenStep('out_path と png: false で drawio_create を呼ぶ', async () =>
        await client.callTool({ name: 'drawio_create', arguments: input }, { timeout: REQUEST_TIMEOUT_MS }))

      thenStepSync('HTML のパスとテーマ情報を返し、HTML は draw.io への移動先を含む', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(called)).toEqual({ event: 'drawio.url.done', file: outPath, theme: { source: 'default', fonts: { body: ['sans-serif'] } } })
        const written = stepSync('書き出された HTML を読む', () => readOutput(outPath))
        expect(written.startsWith('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n')).toBe(true)
        expect(written).toContain('<meta http-equiv="refresh" content="0;url=https://app.diagrams.net/')
        expect(written).toContain('<a id="target" href="https://app.diagrams.net/')
      })
    })
  }, 60_000)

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

  it('`evidence_create` は、入力の仕様から xlsx を実際のファイルに書き出す', async () => {
    // 成果物をファイルとして書くツールを実プロセスで 1 本通す（dist 経由のサーバが xlsx を残すかは、ここでしか見られない）。Chromium と LibreOffice は使わない。
    await explains('`evidence_create` ツールのテストです。画像 1 枚を含む仕様を渡した場合に、エラーにならず、`out_path` へ空でない xlsx を書き出し、結果に項目数 1 と空の `skipped` を返すことを確認します。')
    const imagePath = workDirectory('01-login.png')
    const specPath = workDirectory('spec.json')
    stepSync('画像 1 枚のエビデンスの仕様を書き出す', () => {
      writeFileSync(imagePath, buildPng(80, 60))
      writeFileSync(specPath, JSON.stringify({
        title: 'MCP 経由のエビデンス',
        createdDate: '2026-08-26',
        items: [{ imagePath, caption: 'ログイン画面' }],
      }), 'utf8')
    })
    const outPath = workDirectory('evidence.xlsx')

    await withClient(async (client, readStderr) => {
      const input = givenStepSync('callTool に渡す入力がある', () => [{ name: 'evidence_create', arguments: { input_path: specPath, out_path: outPath } }, { timeout: REQUEST_TIMEOUT_MS }] satisfies Parameters<typeof client.callTool>)
      const called = await whenStep('仕様を指して evidence_create を呼ぶ', async () => await client.callTool(...input))
      await attachFile('エビデンスの xlsx', outPath)

      thenStepSync('エラーなく結果を返し、項目数が 1 で skipped が空になる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(structuredOf(called)).not.toHaveProperty('kind')
        expect(dataOf(called)).toMatchObject({ event: 'result', outPath, items: 1, skipped: [] })
      })
      thenStepSync('書き出した xlsx が空でない', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(statSync(outPath).size).toBeGreaterThan(0)
      })
    })
  }, 60_000)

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
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))

      thenStepSync('lint が完了し、違反が無い', () => {
        expect(linted.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const lintData = dataOf(linted)
        expect(lintData['violations'], `lint 違反: ${JSON.stringify(lintData['violations'])}`).toEqual([])
        expect(lintData['event']).toBe('slide.lint.done')
      })
    })
  }, 120_000)

  // ポートは OS に選ばせて `port` で渡す (e2e lane は最大 6 並列で動く)。
  // 確保は使う slide_dev 呼び出しの直前で行う。間隔が空くと別 worker が同じ番号を掴み、dev-server-port-in-use になり得る。
  it('`slide_dev` は空きポートを指定すると、実際の slidev の開発サーバーを起動し、デッキを配信する', async () => {
    await explains('`slide_dev` ツールのテストです。空きポートを指定して呼んだ場合に、新規に起動して pid と URL を返し、その URL で Slidev が配信され、`?v=` 付きの配信にも `no-cache` が付くことを確認します。')
    const talkDirectory = workDirectory('dev-start-talk')

    await withClient(async (client, readStderr) => {
      const port = await givenStep('デッキと空きポートがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('dev-start-theme'))
        return await findFreePort()
      })
      const started = await whenStep('空きポートを指定して slide_dev を起動する', async () =>
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))

      thenStepSync('新規に起動し、pid と指定したポートの URL を返す', () => {
        expect(started.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const data = dataOf(started)
        expect(data['event']).toBe('slide.dev.started')
        expect(data['reused']).toBe(false)
        expect(typeof data['pid']).toBe('number')
        expect(data['port']).toBe(port)
        expect(data['url']).toBe(`http://localhost:${String(port)}`)
      })
      await thenStep('URL が Slidev を配信する', async () => {
        // GET が返すのは vite のアプリシェルまで。スライド本体はクライアント側 JS が描くため、配信の確認までに留める。
        const fetched = await step('開発サーバーの URL を取得する', () => fetch(String(dataOf(started)['url'])))
        const html = await fetched.text()
        expect(fetched.status).toBe(200)
        expect(html).toContain('slidev:version')
      })
      await thenStep('v パラメータ付きの配信の Cache-Control は no-cache になる', async () => {
        // 起動し直した後もブラウザが古い変換結果を使わないよう、`?v=` 付きの配信にも no-cache が付く。
        const clientEntry = realpathSync(createRequire(path.join(talkDirectory, 'package.json')).resolve('@slidev/client/main.ts'))
        const versioned = await step('v パラメータ付きでクライアントの実体を取得する', () =>
          fetch(`${String(dataOf(started)['url'])}/@fs/${clientEntry}?v=e2e`))
        const cacheControl = versioned.headers.get('cache-control')
        expect(versioned.status).toBe(200)
        expect(cacheControl).toBe('no-cache')
        expect(cacheControl).not.toContain('immutable')
      })
    })
  }, 120_000)

  it('`slide_dev` は使用中のポートを指定すると、起動中のサーバーを止めずに `dev-server-port-in-use` で失敗する', async () => {
    // 実物の空き判定を通すのはここだけ (unit test は判定を差し替えるため、実物が誤って「空き」を返すリグレッションを検出できない)。
    await explains('`slide_dev` ツールのテストです。起動中のデッキがある状態で、別のサーバーが使用中のポートを指定した場合に、`dev-server-port-in-use` で失敗し、起動中のサーバーが生きていることを確認します。')
    const talkDirectory = workDirectory('dev-busy-talk')

    await withClient(async (client, readStderr) => {
      const port = await givenStep('空きポートで起動したデッキがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('dev-busy-theme'))
        const freePort = await findFreePort()
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: freePort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        return freePort
      })
      const occupiedServer = createServer()
      try {
        const blocked = await whenStep('別のサーバーで塞いだポートを指定して slide_dev を呼ぶ', async () => {
          await new Promise<void>((resolve, reject) => {
            occupiedServer.on('error', reject)
            occupiedServer.listen(0, '0.0.0.0', resolve)
          })
          const address = occupiedServer.address()
          if (address === null || typeof address === 'string') {
            throw new Error('使用中ポートを特定できませんでした')
          }
          return await client.callTool(
            { name: 'slide_dev', arguments: { dir: talkDirectory, port: address.port } },
            { timeout: DEV_SERVER_TIMEOUT_MS },
          )
        })

        await thenStep('dev-server-port-in-use で失敗し、起動中のサーバーが生きている', async () => {
          expect(blocked.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
          expect(dataOf(blocked)['kind']).toBe('dev-server-port-in-use')
          expect(await isPortListening(port)).toBe(true)
        })
      }
      finally {
        await new Promise<void>((resolve) => {
          occupiedServer.close(() => {
            resolve()
          })
        })
      }
    })
  }, 120_000)

  it('`slide_dev` は起動中のデッキへ呼び直すと、新しく起こさず同じポートで再利用する', async () => {
    await explains('`slide_dev` ツールのテストです。起動中の talk-dir へポートを指定せずに呼び直したとき、新しく起こさず、同じポートで再利用したことを返すことを確認します。')
    const talkDirectory = workDirectory('dev-reuse-talk')

    await withClient(async (client) => {
      const port = await givenStep('空きポートで起動したデッキがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('dev-reuse-theme'))
        const freePort = await findFreePort()
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: freePort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        return freePort
      })
      const reused = await whenStep('起動中のデッキへ slide_dev を呼び直す', async () =>
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))

      thenStepSync('同じポートで再利用したことを返す', () => {
        expect(dataOf(reused)).toMatchObject({ event: 'slide.dev.reused', reused: true, port })
      })
    })
  }, 120_000)

  it('`slide_dev` は別のポートを指定すると、起動中のサーバーを止めてそのポートで開き直す', async () => {
    await explains('`slide_dev` ツールのテストです。起動中の talk-dir へ別の空きポートを指定した場合に、新しいポートで開き直し、元のポートが解放されることを確認します。')
    const talkDirectory = workDirectory('dev-reopen-talk')

    await withClient(async (client, readStderr) => {
      const port = await givenStep('空きポートで起動したデッキがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('dev-reopen-theme'))
        const freePort = await findFreePort()
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: freePort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        return freePort
      })
      const reopenedPort = await findFreePort()
      const reopened = await whenStep('別のポートを指定して slide_dev を呼ぶ', async () =>
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: reopenedPort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))

      await thenStep('別のポートで起動し直し、元のポートが解放される', async () => {
        expect(reopened.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(reopened)).toMatchObject({ event: 'slide.dev.started', reused: false, port: reopenedPort })
        expect(await isPortListening(reopenedPort)).toBe(true)
        await expectPortReleased(port)
      })
    })
  }, 120_000)

  it('`slide_dev` に `stop: true` を渡すと、起動中のサーバーを止めてポートを解放する', async () => {
    await explains('`slide_dev` ツールのテストです。起動中の talk-dir へ `stop: true` を渡した場合に、停止したことを返し、使っていたポートが解放されることを確認します。')
    const talkDirectory = workDirectory('dev-stop-talk')

    await withClient(async (client) => {
      const port = await givenStep('空きポートで起動したデッキがある', async () => {
        await createDeck(client, talkDirectory, workDirectory('dev-stop-theme'))
        const freePort = await findFreePort()
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: freePort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        return freePort
      })
      const stopped = await whenStep('stop: true で slide_dev を呼ぶ', async () =>
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, stop: true } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))

      await thenStep('停止したことを返し、使っていたポートが解放される', async () => {
        expect(dataOf(stopped)).toMatchObject({ event: 'slide.dev.stopped', stopped: true, port })
        await expectPortReleased(port)
      })
    })
  }, 120_000)

  it('止めずに残した開発サーバーは、クライアントを閉じる (サーバーの標準入力が終わる) とポートを解放する', async () => {
    // 止め忘れたサーバが、MCP サーバの終了 (client.close() → stdin EOF) で回収される。detach しない設計の証明はここにしかない。
    await explains('`slide_dev` ツールの後始末のテストです。開発サーバーを止めずに残したままクライアントを閉じた場合に、残したサーバーのポートが解放されることを確認します。')
    const talkDirectory = workDirectory('dev-close-talk')
    const transport = makeTransport()
    drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e-close', version: '0.0.0' })

    try {
      const port = await givenStep('止めずに残した開発サーバーがある', async () => {
        await client.connect(transport, { timeout: REQUEST_TIMEOUT_MS })
        await createDeck(client, talkDirectory, workDirectory('dev-close-theme'))
        const freePort = await findFreePort()
        await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: freePort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        return freePort
      })
      await whenStep('クライアントを閉じる', async () => {
        await client.close()
      })

      await thenStep('残したサーバーのポートが解放される', async () => {
        expect(await isPortReleasedAfterWait(port), `ポート ${String(port)} が解放されていない`).toBe(true)
      })
    }
    finally {
      await ignoreRejection(client.close())
    }
  }, 120_000)

  it('親プロセスへ `SIGTERM` を送っても、開発サーバーを終了させる', async () => {
    // 終了の契機は stdin EOF / SIGTERM / SIGINT / exit の 4 本。in-process の serve.test.ts は signals のテストダブルまでなので、実運用で主な SIGTERM をここで 1 本通す。
    await explains('`slide_dev` ツールの後始末のテストです。開発サーバーを起動した状態で、MCP サーバーのプロセスへ `SIGTERM` を送った場合に、開発サーバーのポートが解放され、MCP サーバーも終了することを確認します。')
    const talkDirectory = workDirectory('sigterm-talk')
    const transport = makeTransport()
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e-sigterm', version: '0.0.0' })

    try {
      const started = await givenStep('SIGTERM を試すサーバに、開発サーバーが起動している', async () => {
        await client.connect(transport, { timeout: REQUEST_TIMEOUT_MS })
        const created = await client.callTool(
          { name: 'slide_create', arguments: { project_dir: talkDirectory, theme: createFixtureThemeSpec(workDirectory('sigterm-theme')) } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        // 確保は使う slide_dev 呼び出しの直前で行う (間隔が空くと別 worker に番号を取られ得る)。
        const port = await findFreePort()
        const result = await client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        )
        return { created, port, result, listening: await isPortListening(port) }
      })

      const outcome = await whenStep('MCP サーバのプロセスへ SIGTERM を送る', async () => {
        const pid = transport.pid
        if (typeof pid !== 'number') throw new TypeError('MCP サーバの pid を取得できませんでした')
        process.kill(pid, 'SIGTERM')
        const isReleased = await isPortReleasedAfterWait(started.port)
        // 親も終わること。SIGTERM ハンドラを登録すると既定の即終了が無効になるため、明示 exit が欠けるとサーバが止まらないまま残る。
        const wasReaped = await vi.waitFor(() => {
          if (!isReaped(pid)) throw new Error(`MCP サーバ (pid ${String(pid)}) が終了していない`)
          return true
        }, { timeout: PORT_RELEASE_TIMEOUT_MS, interval: 100 })
        return { released: isReleased, wasReaped }
      })

      thenStepSync('SIGTERM の前に、開発サーバーが指定のポートで起動している', () => {
        expect(started.created.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(started.result.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(started.result)['port']).toBe(started.port)
        expect(started.listening).toBe(true)
      })
      thenStepSync('開発サーバーのポートが解放され、MCP サーバのプロセスが終了する', () => {
        expect(outcome.released, `ポート ${String(started.port)} が解放されていない`).toBe(true)
        expect(outcome.wasReaped).toBe(true)
      })
    }
    finally {
      // 既に SIGTERM で終わっているプロセスへの close。報告先が無いので握り潰す。
      await ignoreRejection(client.close())
    }
  }, 120_000)

  it('Chromium が取得されていない環境で `drawio_export` を呼ぶと、`runtime_setup` を案内する', async () => {
    // 空の browsers root を向けて未取得を作る。実ダウンロードを誘発しないよう opt-in の env は立てない。
    await explains('Chromium が未取得の場合のテストです。ブラウザなしの場合に、`drawio_export` は `chromium-not-installed` で `runtime_setup` を案内することを確認します。')
    const emptyBrowsersRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-test-e2e-nochromium-'))
    try {
      await withClient(async (client, readStderr) => {
        const input = givenStepSync('Chromium が無い環境の入力がある', () => ({ input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR }))
        const blocked = await whenStep('Chromium が無い環境で drawio_export を呼ぶ', async () =>
          await client.callTool({ name: 'drawio_export', arguments: input }, { timeout: REQUEST_TIMEOUT_MS }))

        thenStepSync('chromium-not-installed の失敗を返し、期待する置き場と runtime_setup の案内を含める', () => {
          expect(blocked.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
          expect(dataOf(blocked)).toMatchObject({
            event: 'chromium.unavailable',
            kind: 'chromium-not-installed',
            expectedAt: emptyBrowsersRoot,
          })
          expect(String(dataOf(blocked)['detail'])).toContain('`runtime_setup` tool')
        })
      }, { PLAYWRIGHT_BROWSERS_PATH: emptyBrowsersRoot })
    }
    finally {
      rmSync(emptyBrowsersRoot, { recursive: true, force: true })
    }
  }, 60_000)

  it('Chromium が取得されていない環境で `drawio_export` が失敗した後も、同じプロセスで `drawio_create` は URL を返す', async () => {
    await explains('Chromium が未取得の場合のテストです。`drawio_export` が失敗した後に、同じプロセスで Chromium を要さない `drawio_create` を呼んだ場合に、エラーにならず URL を返すことを確認します。')
    const emptyBrowsersRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-test-e2e-nochromium-'))
    try {
      await withClient(async (client, readStderr) => {
        await givenStep('Chromium が無い環境で drawio_export が失敗した後のサーバにつながっている', async () => {
          await client.callTool(
            { name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR } },
            { timeout: REQUEST_TIMEOUT_MS },
          )
        })
        const succeeded = await whenStep('同じプロセスで drawio_create を呼ぶ', async () =>
          await client.callTool(
            { name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO } },
            { timeout: REQUEST_TIMEOUT_MS },
          ))

        thenStepSync('エラーにならず、https:// で始まる URL を返す', () => {
          expect(succeeded.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
          expect(dataOf(succeeded)['url']).toEqual(expect.stringContaining('https://'))
        })
      }, { PLAYWRIGHT_BROWSERS_PATH: emptyBrowsersRoot })
    }
    finally {
      rmSync(emptyBrowsersRoot, { recursive: true, force: true })
    }
  }, 60_000)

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

  it('エラーを返した呼び出しの後も、同じプロセスが次の呼び出しに応答する', async () => {
    await explains('`pecotv mcp` のエラーからの回復のテストです。存在しない入力で `drawio_create` が失敗した後に、同じプロセスへ正しい入力で呼んだ場合に、エラーにならず URL を返すことを確認します。')
    await withClient(async (client, readStderr) => {
      const failed = await givenStep('drawio_create が存在しない入力で呼ばれている', () =>
        client.callTool(
          { name: 'drawio_create', arguments: { input_path: path.join(CLI_ROOT, 'no-such-dir-980', 'missing.drawio') } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      const succeeded = await whenStep('続けて正しい入力で drawio_create を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      thenStepSync('1 件目の呼び出しがエラーで終わり、2 件目の呼び出しが URL を返して成功する', () => {
        expect(failed.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
        // 2 件目の応答が返れば、1 件目の失敗でプロセスは落ちていない。
        expect(succeeded.isError).toBeUndefined()
        expect(dataOf(succeeded)['url']).toEqual(expect.stringContaining('https://'))
      })
    })
  }, 60_000)
})
