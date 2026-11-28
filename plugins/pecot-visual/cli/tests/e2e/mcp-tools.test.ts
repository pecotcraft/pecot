// CUJ: MCP クライアントが `node dist/main.js` へ stdio 接続し、全ツールを一覧して呼び出す。
//
// in-process の contract / errors テストが見ているのは、応答の形だけ。
// 「実プロセスに登録されたツールが本当に一覧に出て、呼ぶと動くか」は、spawn しないと分からない。
// dist を経由するので、build 対象から漏れたモジュールや実行時 import の失敗も、ここで落ちる。
//
// 対象は次の 5 件に絞る。
//   - drawio_create: out_path 省略と、表示用 HTML を書き出す out_path 付きの 2 通り。
//   - drawio_export: SVG と兄弟 PDF を書き出す。成功と、PDF 失敗の degrade の 2 通りで、chromium 取得済みのときだけ。
//   - evidence_create: xlsx を書き出す。
//   - slide_dev: 実 slidev の dev サーバを起こす。
//   - slide_page: talk-dir へページを書き出す。
// slide_page を入れるのは、参照 yaml の読み取りと 1 ファイルの書き込みだけで、安価にカタログ全件を回せるため。
// drawio_export を入れるのは、次の 2 点を dist から起動したサーバでしか観測できないため。
// 1 点目は応答の pdf に PDF のパスが載ること、2 点目は警告時の warnings。
// in-process テストは embed を mock する。
// slide_convert は実 build や Chromium を起こして、wall time が数分単位になる。
// e2e lane (maxWorkers 制限付き並列) の負荷に見合わないため、含めない。
// 変換本体は既存の e2e が別途カバーしている。
//
// slide_dev だけは、in-process テストで代替できない性質を持つ。
// 子プロセスの実起動・ポートの占有と解放・MCP サーバ終了時に孤児を残さないことは、
// deps 注入では原理的に観測できない。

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
import { step, stepSync } from '../_helpers/step.js'

/**
fixture テーマの見せ方の分類 id を、宣言（references/_common.yaml の layout_categories）の並びのまま返す。
slide_create が返す categories の期待値。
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
slide_dev へ `port` で渡す空きポートを OS に選ばせる。

既定のポート (3030〜3034) は使わない。開発機で動いている実プレビューと取り合うと、
テストの合否が実行環境の状態で変わる。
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
ポートが LISTEN でなくなるまで待つ。kill は非同期なので即時判定にはできない。

偽陰性が原理的に残る。
ポートは findFreePort が OS の ephemeral range から取る。
解放された直後に、e2e lane の別 worker (vitest.e2e.config.ts の maxWorkers、最大 6) が同じ番号を掴むと、
「解放されていない」と判定する。
range の広さから確率は極めて低いが、本 assert が flake として現れたときは、この流れを調べる。
*/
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
      const listed = await step('登録されたツールを一覧する', () => client.listTools(undefined, { timeout: REQUEST_TIMEOUT_MS }))

      stepSync('ツールの件数と名前を比べる', () => {
        expect(listed.tools, `子プロセス stderr: ${readStderr()}`).toHaveLength(EXPECTED_TOOL_COUNT)
        // 件数だけだと「別のツールと入れ替わった」を見逃すため、dist に載ったことを名前でも見る。
        expect(listed.tools.map(tool => tool.name)).toContain('slide_page')
        expect(listed.tools.map(tool => tool.name)).toContain('slide_theme')
      })
      stepSync('各ツールの説明と入力スキーマを比べる', () => {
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
      const called = await step('out_path なしで drawio_create を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      stepSync('URL とテーマ情報の結果を比べる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const data = dataOf(called)
        // out_path を省略した分岐の data は、event / theme / url の 3 キーだけ。
        // in-process の parity テストが、CLI の --json と同形であることを別途 pin している。
        expect(Object.keys(data).toSorted(compareStrings)).toEqual(['event', 'theme', 'url'])
        expect(data['theme']).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
        expect(data['event']).toBe('drawio.url.done')
        expect(data['url']).toEqual(expect.stringContaining('https://'))
      })
    })
  }, 60_000)

  it('`drawio_create` を `out_path` つきで呼ぶと、表示用の HTML を実際のファイルに書き出す', async () => {
    // 利用者が実際に踏むのはこちら (v-drawio スキルが out_path を必須にしている)。
    // in-process のハンドラテストは同一プロセスの fs しか見ない。
    // そのため、dist 経由で起動したサーバが本当に HTML を残すかは、ここでしか観測できない。
    // png: false を渡すので、Chromium は使わない。
    await explains('`drawio_create` ツールのテストです。`out_path` と `png: false` を指定した場合に、表示用の HTML を `out_path` へ書き出し、draw.io の URL へ移動する内容を含むことを確認します。')
    const outPath = workDirectory('diagram.drawio.html')

    await withClient(async (client, readStderr) => {
      const called = await step('out_path と png: false で drawio_create を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO, out_path: outPath, png: false } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      stepSync('結果に HTML のパスとテーマ情報が入ったことを比べる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(called)).toEqual({ event: 'drawio.url.done', file: outPath, theme: { source: 'default', fonts: { body: ['sans-serif'] } } })
      })
      const written = stepSync('書き出された HTML を読む', () => readOutput(outPath))
      stepSync('HTML の冒頭と draw.io への移動先を比べる', () => {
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
      const called = await step('実 Chromium で drawio_export を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR, out_path: outPath } },
          { timeout: DRAWIO_EXPORT_TIMEOUT_MS },
        ))
      await attachFile('書き出した SVG', outPath)
      await attachFile('書き出した PDF', pdfPath)

      stepSync('結果の SVG と PDF のパスを比べる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(called)).toMatchObject({
          event: 'drawio.export.done',
          file: outPath,
          pdf: pdfPath,
          pdfFailed: false,
        })
      })
      stepSync('書き出した SVG の有無と PDF の先頭を比べる', () => {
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
      const called = await step('PDF の生成を失敗させて drawio_export を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_export', arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR, out_path: outPath } },
          { timeout: DRAWIO_EXPORT_TIMEOUT_MS },
        ))
      await attachFile('書き出した SVG', outPath)

      stepSync('エラーにならず pdfFailed と警告が返ったことを比べる', () => {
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
      stepSync('SVG だけが残ったことを比べる', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(existsSync(pdfPath)).toBe(false)
      })
    }, { PECOTV_FORCE_PDF_FAIL: '1' })
  }, DRAWIO_EXPORT_TIMEOUT_MS + 30_000)

  it('`evidence_create` は、入力の仕様から xlsx を実際のファイルに書き出す', async () => {
    // 成果物をファイルとして書くツールを、実プロセスで 1 本通す。
    // in-process の unit test では同一プロセスの fs しか見ない。
    // そのため、dist 経由で起動したサーバが本当に xlsx を残すかは、ここでしか観測できない。
    // Chromium と LibreOffice のどちらも起動しないので、skip 条件は要らない。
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
      const called = await step('仕様を指して evidence_create を呼ぶ', () =>
        client.callTool(
          { name: 'evidence_create', arguments: { input_path: specPath, out_path: outPath } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      await attachFile('エビデンスの xlsx', outPath)

      stepSync('項目数 1 と空の skipped の結果を比べる', () => {
        expect(called.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(structuredOf(called)).not.toHaveProperty('kind')
        expect(dataOf(called)).toMatchObject({ event: 'result', outPath, items: 1, skipped: [] })
      })
      stepSync('書き出した xlsx が空でないことを比べる', () => {
        expect(existsSync(outPath)).toBe(true)
        expect(statSync(outPath).size).toBeGreaterThan(0)
      })
    })
  }, 60_000)

  it('`slide_page` は、talk-dir のレイアウトの一覧に含まれるすべてのレイアウトのページを実際のファイルに書き出す', async () => {
    // 実プロセスの talk-dir に対して、カタログに載る全レイアウトを 1 本の接続で順に回す
    // (ファイル読みと 1 ファイル書き込みだけなので spawn 1 回で足りる)。レイアウト名は
    // テスト側に書き写さず slide_create の layouts から取る — 書き写すとレイアウトを
    // 足したときに片側だけ古くなる。
    await explains('`slide_page` ツールのテストです。全レイアウトを順に指定した場合に、各ページを書き出し、未知のレイアウトと既存のページは拒否し、`slide_lint` の違反がないことを確認します。')
    const talkDirectory = workDirectory('page-talk')

    await withClient(async (client, readStderr) => {
      const created = await step('slide_create でデッキを作る', () =>
        client.callTool(
          { name: 'slide_create', arguments: { project_dir: talkDirectory, theme: createFixtureThemeSpec(workDirectory('page-theme')) } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      stepSync('slide_create がエラーにならなかったことを比べる', () => {
        expect(created.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
      })

      const { layouts, categories, categoryIds } = stepSync('slide_create の結果からレイアウトと分類を取り出す', () => {
        const layoutList = dataOf(created)['layouts']
        if (!Array.isArray(layoutList)) throw new TypeError('slide_create が layouts を返していません')
        // 見せ方の分類も同じ応答に載り、layouts[].category と必ず join できる。
        const categoryList = dataOf(created)['categories']
        if (!Array.isArray(categoryList)) throw new TypeError('slide_create が data.categories を返していません')
        return {
          layouts: layoutList,
          categories: categoryList,
          categoryIds: categoryList.map(entry => (isRecord(entry) ? entry['id'] : undefined)),
        }
      })
      stepSync('分類の id が宣言どおりで、各レイアウトがいずれかの分類に属することを比べる', () => {
        expect(layouts.length).toBeGreaterThan(0)
        expect(categoryIds).toEqual(fixtureCategoryIds())
        for (const entry of layouts) {
          if (!isRecord(entry)) throw new Error('layouts の要素が object ではありません')
          expect(categoryIds).toContain(entry['category'])
        }
      })

      stepSync('レイアウトが分類の順に並ぶことと、同じ分類で stable が先に来ることを比べる', () => {
        // 群化順も実プロセス経由で押さえる。スキル指示文は「分類を決めてから、その分類の
        // レイアウトを数える」と書いており、並びが崩れると数える範囲がずれる。
        const ranks = layouts.map(entry => categoryIds.indexOf(isRecord(entry) ? entry['category'] : undefined))
        expect(ranks).toEqual(ranks.toSorted((a, b) => a - b))

        // 同一分類の中では stable が deprecated に先行する。
        const deprecatedSeen = new Set<string>()
        const stableAfterDeprecated: string[] = []
        for (const entry of layouts) {
          if (!isRecord(entry)) throw new Error('layouts の要素が object ではありません')
          const category = String(entry['category'])
          if (entry['deprecated'] === true) deprecatedSeen.add(category)
          else if (deprecatedSeen.has(category)) stableAfterDeprecated.push(String(entry['layout']))
        }
        expect(stableAfterDeprecated).toEqual([])
      })

      const generatedFiles: string[] = []
      await step('全レイアウトのページを slide_page で書き出し、内容を比べる', async () => {
        for (const entry of layouts) {
          if (!isRecord(entry)) throw new Error('layouts の要素が object ではありません')
          const layout = String(entry['layout'])
          const file = `e2e-${layout}`
          const target = path.join(talkDirectory, 'pages', `${file}.md`)

          // MCP の tools/call は直列キューで処理されるため、並列化しても短縮しない。
          const called = await client.callTool(
            { name: 'slide_page', arguments: { layout, dir: talkDirectory, file } },
            { timeout: REQUEST_TIMEOUT_MS },
          )

          expect(called.isError, `${layout}: ${readStderr()}`).toBeUndefined()
          expect(dataOf(called), `layout: ${layout}`).toMatchObject({
            event: 'slide.page.done',
            layout,
            category: entry['category'],
            deprecated: entry['deprecated'],
            path: target,
          })

          // 実プロセス経由でも欠損なく届き、貼れば書き始められる形になっていること。
          const written = readOutput(target)
          expect(written.startsWith('---\n'), `layout: ${layout}`).toBe(true)
          expect(written.endsWith('---\n'), `layout: ${layout}`).toBe(true)
          expect(written, `layout: ${layout}`).toContain(`layout: ${layout}`)
          generatedFiles.push(`${file}.md`)
        }
      })

      // 未知名は選択可能な一覧つきで失敗し、ページも作らない。
      const unknown = await step('存在しないレイアウトで slide_page を呼ぶ', () =>
        client.callTool(
          { name: 'slide_page', arguments: { layout: 'no-such-layout', dir: talkDirectory, file: 'e2e-unknown' } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      stepSync('unknown-layout の失敗と、ページが作られないことを比べる', () => {
        expect(unknown.isError).toBe(true)
        expect(dataOf(unknown)['kind']).toBe('unknown-layout')
        expect(dataOf(unknown)['layouts']).toHaveLength(layouts.length)
        expect(dataOf(unknown)['categories']).toHaveLength(categories.length)
        expect(existsSync(path.join(talkDirectory, 'pages', 'e2e-unknown.md'))).toBe(false)
      })

      // 既存ページは、force なしなら触らない。force: true なら上書きする。
      const existing = path.join(talkDirectory, 'pages', 'e2e-cover.md')
      const refused = await step('既存のページへ force なしで slide_page を呼ぶ', () =>
        client.callTool(
          { name: 'slide_page', arguments: { layout: 'section', dir: talkDirectory, file: 'e2e-cover' } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      stepSync('file-exists の失敗と、既存ページが変わらないことを比べる', () => {
        expect(refused.isError).toBe(true)
        expect(dataOf(refused)['kind']).toBe('file-exists')
        expect(readOutput(existing)).toContain('layout: cover')
      })

      const overwritten = await step('既存のページへ force: true で slide_page を呼ぶ', () =>
        client.callTool(
          { name: 'slide_page', arguments: { layout: 'section', dir: talkDirectory, file: 'e2e-cover', force: true } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      stepSync('既存ページが上書きされたことを比べる', () => {
        expect(overwritten.isError).toBeUndefined()
        expect(readOutput(existing)).toContain('layout: section')
      })

      // 生成したページを全件 slides.md へ登録して lint する。examples から取った雛形が
      // そのままで lint クリーンであることは、slide_page が「貼れば書き始められる形」を
      // 返す前提そのもの。参照 yaml の examples が破損するとここで落ちる。
      stepSync('生成したページを slides.md に全件登録する', () => {
        const slidesPath = path.join(talkDirectory, 'slides.md')
        const entries = generatedFiles.map(name => `\n---\nsrc: ./pages/${name}\n---\n`).join('')
        writeFileSync(slidesPath, `${readFileSync(slidesPath, 'utf8')}${entries}`, 'utf8')
      })

      const linted = await step('登録したデッキを slide_lint にかける', () =>
        client.callTool(
          { name: 'slide_lint', arguments: { dir: talkDirectory } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      stepSync('lint の違反が無いことを比べる', () => {
        expect(linted.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const lintData = dataOf(linted)
        expect(lintData['violations'], `lint 違反: ${JSON.stringify(lintData['violations'])}`).toEqual([])
        expect(lintData['event']).toBe('slide.lint.done')
      })
    })
  }, 120_000)

  it('`slide_dev` は実際の slidev の開発サーバーを起動し、停止とサーバーの終了でポートを解放する', async () => {
    // 実プロセスでしか観測できないものを 1 本にまとめる。
    //   - 実 slidev が起動して、応答 URL でデッキを配信すること。
    //   - 使用中ポートを指定すると、既存を止めずに失敗すること。
    //   - stop でポートが解放されること。
    //   - 止め忘れたサーバが、MCP サーバの終了 (client.close() → stdin EOF) で回収されること。
    // ポートは OS に選ばせて `port` で渡す (e2e lane は最大 6 並列で動く)。
    // 確保は、使う slide_dev 呼び出しの直前で行う。
    // 確保から使用までの間隔が空くと、その間に別 worker が同じ番号を掴み、dev-server-port-in-use になり得る。
    await explains('`slide_dev` ツールのテストです。起動・再利用・使用中のポートの拒否・停止を順に呼んだ場合に、起動した開発サーバーが応答し、停止したサーバーと、クライアントの終了時に残ったサーバーのポートが解放されることを確認します。')
    const talkDirectory = workDirectory('dev-talk')
    let leftRunningPort = 0

    await withClient(async (client, readStderr) => {
      const created = await step('slide_create でデッキを作る', () =>
        client.callTool(
          { name: 'slide_create', arguments: { project_dir: talkDirectory, theme: createFixtureThemeSpec(workDirectory('dev-theme')) } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      stepSync('slide_create がエラーにならなかったことを比べる', () => {
        expect(created.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
      })

      const port = await findFreePort()
      const started = await step('空きポートを指定して slide_dev を起動する', () =>
        client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      const startedData = stepSync('起動の結果を比べる', () => {
        expect(started.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        const data = dataOf(started)
        expect(data['event']).toBe('slide.dev.started')
        expect(data['reused']).toBe(false)
        expect(typeof data['pid']).toBe('number')
        expect(data['port']).toBe(port)
        expect(data['url']).toBe(`http://localhost:${String(port)}`)
        return data
      })

      // GET が返すのは vite のアプリシェルまで。スライド本体はクライアント側 JS が描くため、
      // ここで見るのは「Slidev が配信している」ところまで (描画の合否は利用者の目視)。
      const { response, html } = await step('開発サーバーの URL を取得する', async () => {
        const fetched = await fetch(String(startedData['url']))
        return { response: fetched, html: await fetched.text() }
      })
      stepSync('Slidev が配信していることを比べる', () => {
        expect(response.status).toBe(200)
        expect(html).toContain('slidev:version')
      })

      // 起動し直した後もブラウザが古い変換結果を使わないよう、`?v=` 付きの配信にも no-cache が付く。
      // Vite の既定は `max-age=31536000,immutable` で、`vite.config.ts` の server.headers がそれを上書きする。
      // @slidev/client の実体は、Slidev が使うものと同じ talk-dir の node_modules から求める。
      const versioned = await step('v パラメータ付きでクライアントの実体を取得する', () => {
        const clientEntry = realpathSync(createRequire(path.join(talkDirectory, 'package.json')).resolve('@slidev/client/main.ts'))
        return fetch(`${String(startedData['url'])}/@fs/${clientEntry}?v=e2e`)
      })
      stepSync('Cache-Control が no-cache であることを比べる', () => {
        const cacheControl = versioned.headers.get('cache-control')
        expect(versioned.status).toBe(200)
        expect(cacheControl).toBe('no-cache')
        expect(cacheControl).not.toContain('immutable')
      })

      // 使用中のポートを指定すると、別ポートへ移らず既存のデッキを止めずに失敗する。
      // 実物の空き判定を通すのはここだけ (unit test は判定を差し替えるため、実物が誤って
      // 「空き」を返す回帰を検出できない)。
      const occupiedServer = createServer()
      try {
        const occupiedAddress = await step('別のサーバーでポートを塞ぐ', async () => {
          await new Promise<void>((resolve, reject) => {
            occupiedServer.on('error', reject)
            occupiedServer.listen(0, '0.0.0.0', resolve)
          })
          const address = occupiedServer.address()
          if (address === null || typeof address === 'string') {
            throw new Error('使用中ポートを特定できませんでした')
          }
          return address
        })

        const blocked = await step('塞がれたポートを指定して slide_dev を呼ぶ', () =>
          client.callTool(
            { name: 'slide_dev', arguments: { dir: talkDirectory, port: occupiedAddress.port } },
            { timeout: DEV_SERVER_TIMEOUT_MS },
          ))
        await step('dev-server-port-in-use で失敗し、既存のサーバーが生きていることを比べる', async () => {
          expect(blocked.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
          expect(dataOf(blocked)['kind']).toBe('dev-server-port-in-use')
          expect(await isPortListening(port)).toBe(true)
        })
      }
      finally {
        // ポート番号は listen の時点で既に得ており、close の失敗で結果は変わらない。
        await new Promise<void>((resolve) => {
          occupiedServer.close(() => {
            resolve()
          })
        })
      }

      // 同じ talk-dir の再呼び出しは新しく起こさず、同じ URL を返す。使用中ポートでの
      // 失敗の直後でも、起動中のデッキ自体は影響を受けていないことも合わせて確かめる。
      const reused = await step('起動中のデッキへ slide_dev を呼び直す', () =>
        client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      stepSync('同じポートで再利用されたことを比べる', () => {
        expect(dataOf(reused)).toMatchObject({ event: 'slide.dev.reused', reused: true, port })
      })

      // 別のポートを指定すると、起動中のサーバを止めてそのポートで開き直す。
      const reopenedPort = await findFreePort()
      const reopened = await step('別のポートを指定して slide_dev を呼ぶ', () =>
        client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: reopenedPort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      await step('別のポートで開き直され、元のポートが解放されたことを比べる', async () => {
        expect(reopened.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(reopened)).toMatchObject({ event: 'slide.dev.started', reused: false, port: reopenedPort })
        expect(await isPortListening(reopenedPort)).toBe(true)
        await expectPortReleased(port)
      })

      const stopped = await step('stop: true で slide_dev を止める', () =>
        client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, stop: true } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      await step('停止の結果と、ポートの解放を比べる', async () => {
        expect(dataOf(stopped)).toMatchObject({ event: 'slide.dev.stopped', stopped: true, port: reopenedPort })
        await expectPortReleased(reopenedPort)
      })

      // 最後の 1 本は止めずに残す。detach しない設計の証明はここから先にしかない。
      const leftRunningTargetPort = await findFreePort()
      const leftRunning = await step('止めずに残す slide_dev を起動する', () =>
        client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port: leftRunningTargetPort } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      leftRunningPort = Number(dataOf(leftRunning)['port'])
      await step('残したサーバーが応答していることを比べる', async () => {
        expect(await isPortListening(leftRunningPort)).toBe(true)
      })
    })

    // withClient は client.close() まで済ませている。stdin の EOF で サーバが終わると、
    // 預かっていた dev サーバも道連れになる (孤児を残さない)。
    await step('クライアントを閉じた後に、残したサーバーのポートが解放されたことを比べる', () =>
      expectPortReleased(leftRunningPort))
  }, 120_000)

  it('親プロセスへ `SIGTERM` を送っても、開発サーバーを終了させる', async () => {
    // 終了の契機は stdin EOF / SIGTERM / SIGINT / 'exit' の 4 本ある。
    // in-process の serve.test.ts が見ているのはフェイクの signals までで、実シグナルは通っていない。
    // SIGTERM は実運用の主な流れになり得る。
    // MCP SDK の close は stdin を閉じて 2 秒待ち、終了していなければ SIGTERM を撃つ。
    // そのため、ここで 1 本通す。
    await explains('`slide_dev` ツールの後始末のテストです。開発サーバーを起動した状態で、MCP サーバーのプロセスへ `SIGTERM` を送った場合に、開発サーバーのポートが解放され、MCP サーバーも終了することを確認します。')
    const talkDirectory = workDirectory('sigterm-talk')
    const transport = makeTransport()
    const readStderr = drainStderr(transport.stderr)
    const client = new AttachingClient({ name: 'pecotv-e2e-sigterm', version: '0.0.0' })

    try {
      await step('SIGTERM を試すサーバにつなぐ', () => client.connect(transport, { timeout: REQUEST_TIMEOUT_MS }))
      const created = await step('slide_create でデッキを作る', () =>
        client.callTool(
          { name: 'slide_create', arguments: { project_dir: talkDirectory, theme: createFixtureThemeSpec(workDirectory('sigterm-theme')) } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      stepSync('slide_create がエラーにならなかったことを比べる', () => {
        expect(created.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
      })

      // 確保は使う slide_dev 呼び出しの直前で行う (間隔が空くと別 worker に番号を取られ得る)。
      const port = await findFreePort()
      const started = await step('空きポートを指定して slide_dev を起動する', () =>
        client.callTool(
          { name: 'slide_dev', arguments: { dir: talkDirectory, port } },
          { timeout: DEV_SERVER_TIMEOUT_MS },
        ))
      await step('開発サーバーが指定のポートで起動したことを比べる', async () => {
        expect(started.isError, `子プロセス stderr: ${readStderr()}`).toBeUndefined()
        expect(dataOf(started)['port']).toBe(port)
        expect(await isPortListening(port)).toBe(true)
      })

      const pid = transport.pid
      if (typeof pid !== 'number') throw new TypeError('MCP サーバの pid を取得できませんでした')
      stepSync('MCP サーバのプロセスへ SIGTERM を送る', () => {
        process.kill(pid, 'SIGTERM')
      })

      await step('開発サーバーのポートの解放を比べる', () => expectPortReleased(port))
      // 親も終わること。SIGTERM ハンドラを登録すると既定の即終了が無効になるため、
      // 明示 exit が欠けるとサーバが止まらないまま残る。
      await step('MCP サーバのプロセスの終了を比べる', () =>
        vi.waitFor(() => {
          expect(isReaped(pid), `MCP サーバ (pid ${String(pid)}) が終了していない`).toBe(true)
        }, { timeout: PORT_RELEASE_TIMEOUT_MS, interval: 100 }))
    }
    finally {
      // 既に SIGTERM で終わっているプロセスへの close。報告先が無いので握り潰す。
      await ignoreRejection(client.close())
    }
  }, 120_000)

  it('Chromium が取得されていなくてもサーバーは動き続け、Chromium を使うツールは `runtime_setup` を案内する', async () => {
    // サーバは接続を MCP_TIMEOUT に収めるため chromium を起動条件から外し、デフォルトでは
    // 取得もしない (サーバ起動時)。未取得のまま呼ばれたときの見え方は、サーバプロセス側の
    // 環境でしか作れないのでここで観測する。空の browsers root を向けて未取得を作る。
    // 実ダウンロードを誘発しないよう opt-in の env は立てない。
    await explains('Chromium が未取得の場合のテストです。ブラウザなしの場合に、`drawio_export` は `chromium-not-installed` で `runtime_setup` を案内し、`drawio_create` は成功することを確認します。')
    const emptyBrowsersRoot = mkdtempSync(path.join(tmpdir(), 'pecotv-test-e2e-nochromium-'))
    try {
      await withClient(async (client, readStderr) => {
        const blocked = await step('Chromium が無い環境で drawio_export を呼ぶ', () =>
          client.callTool(
            {
              name: 'drawio_export',
              arguments: { input_path: MINIMAL_DRAWIO, icons_dir: ICONS_DIR },
            },
            { timeout: REQUEST_TIMEOUT_MS },
          ))

        stepSync('chromium-not-installed と runtime_setup の案内を比べる', () => {
          expect(blocked.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
          expect(dataOf(blocked)).toMatchObject({
            event: 'chromium.unavailable',
            kind: 'chromium-not-installed',
            expectedAt: emptyBrowsersRoot,
          })
          expect(String(dataOf(blocked)['detail'])).toContain('`runtime_setup` tool')
        })

        // chromium を要さない呼び出しは同じプロセスでそのまま通る (サーバは落ちていない)。
        const succeeded = await step('同じプロセスで drawio_create を呼ぶ', () =>
          client.callTool(
            { name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO } },
            { timeout: REQUEST_TIMEOUT_MS },
          ))

        stepSync('drawio_create が URL を返したことを比べる', () => {
          expect(succeeded.isError).toBeUndefined()
          expect(dataOf(succeeded)['url']).toEqual(expect.stringContaining('https://'))
        })
      }, { PLAYWRIGHT_BROWSERS_PATH: emptyBrowsersRoot })
    }
    finally {
      rmSync(emptyBrowsersRoot, { recursive: true, force: true })
    }
  }, 60_000)

  it.skipIf(!isChromiumReady)('`runtime_setup` は、Chromium が取得済みならダウンロードせずに成功を返す', async () => {
    // 実プロセス経由で runtime_setup が呼べること (dist に含まれ、引数なしで通ること) を見る。
    // runtime_setup は取得済みでも `playwright install chromium` を実行する (判定が「取得済み」に
    // 倒れていても実体が欠けていることがあるため)。取得済みホストでは Playwright 側が
    // skip して数秒で返る。取得済みでないホストでは 120MB を落としに行くので skip する
    // — 実ダウンロードを伴う処理は bootstrap CUJ 13 が持つ。
    // browsers root は上書きしない (上書きすると必ず実ダウンロードになる)。
    await explains('`runtime_setup` ツールのテストです。Chromium が取得済みの場合に、`setup.skipped` を返し、ランタイムと Chromium のどちらもダウンロードしないことを確認します。')
    await withClient(async (client, readStderr) => {
      const called = await step('取得済みの環境で runtime_setup を呼ぶ', () =>
        client.callTool(
          { name: 'runtime_setup', arguments: {} },
          { timeout: SETUP_TIMEOUT_MS },
        ))

      stepSync('ダウンロードせずに skipped を返したことを比べる', () => {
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
      const failed = await step('存在しない入力で drawio_create を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_create', arguments: { input_path: path.join(CLI_ROOT, 'no-such-dir-980', 'missing.drawio') } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))
      const succeeded = await step('続けて正しい入力で drawio_create を呼ぶ', () =>
        client.callTool(
          { name: 'drawio_create', arguments: { input_path: MINIMAL_DRAWIO } },
          { timeout: REQUEST_TIMEOUT_MS },
        ))

      stepSync('1 件目の失敗と、2 件目の成功を比べる', () => {
        expect(failed.isError, `子プロセス stderr: ${readStderr()}`).toBe(true)
        // 2 件目の応答が返れば、1 件目の失敗でプロセスは落ちていない (SC-005)。
        expect(succeeded.isError).toBeUndefined()
        expect(dataOf(succeeded)['url']).toEqual(expect.stringContaining('https://'))
      })
    })
  }, 60_000)
})
