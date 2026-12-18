// Issue #491 — InProcessSlidevPptxPipeline（subprocess 撤去後）の smoke（`pnpm test:e2e` のみ）。minimal Slidev project から PPTX を生成し、旧 subprocess 方式が cli bundle に無いこと・done event・slide1.xml を確かめる。
// #1147: 変換方式（既定 = 1 パス方式 / `--no-single-pass`・`PECOTV_SINGLE_PASS=0`）も done payload で確かめる。
// あわせて、print ルートの無い deck が現行の方式へ即時に退避することも見る。

/* eslint-disable security/detect-non-literal-fs-filename */
/* eslint-disable vitest/no-disabled-tests -- context.skip() は Chromium 未 install 時の実行時 skip。
   恒久的に無効化したテストではない */
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { XmldomXmlEngine } from '../../src/infra/pptx-ooxml/xml-engine.js'
import { YauzlYazlPptxArchive } from '../../src/infra/pptx-ooxml/archive.js'
import { CONTAINER_APPEAR_TIMEOUT_MS } from '../../src/infra/slidev-to-pptx/single-pass-worker.js'
import { attachFile } from '../_helpers/attach.js'
import { spawnToolSync } from '../_helpers/pecotv-e2e-run.js'
import {
  expectConvertRouteFromEnvironment,
  singlePassFallbackWarnings,
} from '../_helpers/single-pass-route.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

function walkJsFiles(root: string): string[] {
  const out: string[] = []
  const entries = readdirSync(root, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(root, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkJsFiles(full))
    }
    else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full)
    }
  }
  return out
}

const HERE = import.meta.dirname
const CLI_ROOT = path.resolve(HERE, '..', '..')
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const CLI_DIST = path.join(CLI_ROOT, 'dist', 'main.js')
// fixture は元位置で実行し、staging artifact（dist/, pptx/, index.html）を afterEach で消す。
// tmp コピーは pnpm hoist された deps を解決できず、theme-default not found になる。
// この fixture を書き換え・掃除するのは本ファイルだけにする（共有すると並列実行で一方の cleanup が他方の成果物を消す。新規 e2e は専用 fixture を使う）。
const FIXTURE_DIR = path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev')
const FIXTURE_STAGING_PATHS: readonly string[] = ['dist', 'pptx', 'index.html']
/**
fixture（minimal-slidev）のステップ数。スライド 1 枚・v-click 無し
*/
const FIXTURE_STEP_COUNT = 1

const temporaryRoot = useTemporaryDirectory('pecotv-491-smoke-', { hook: 'all' })

function isChromiumCached(): boolean {
  // Playwright は PLAYWRIGHT_BROWSERS_PATH が指す場所へ install する。未設定時のみ
  // 既定の ~/.cache/ms-playwright を見る。
  const cacheRoot = process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? path.join(homedir(), '.cache', 'ms-playwright')
  return existsSync(cacheRoot) && readdirSync(cacheRoot).some(entry => entry.startsWith('chromium-'))
}

const CHROMIUM_SKIP_NOTE
  = 'Playwright Chromium 未 install（`pnpm --filter @pecot/pecotv-cli exec playwright install chromium`）'

interface JsonEvent {
  readonly event?: string
  readonly warnings?: readonly string[]
  readonly cache?: Readonly<{ hits: number, misses: number }>
  readonly timings?: Readonly<{
    readonly scan?: number
    readonly phase1?: number
    readonly phase2?: number
    readonly perSlide?: readonly Readonly<{ key: string, elapsedMs: number, phases?: Readonly<{ goto: number }> }>[]
    readonly singlePass?: unknown
  }>
}

function isJsonEvent(value: unknown): value is JsonEvent {
  return typeof value === 'object' && value !== null
}

/**
stdout の JSON 行から slide.convert.done を取り出す。
*/
function doneEventOf(stdout: string): JsonEvent | undefined {
  for (const line of stdout.trim().split('\n')) {
    if (line === '') continue
    try {
      const parsed: unknown = JSON.parse(line)
      if (isJsonEvent(parsed) && parsed.event === 'slide.convert.done') return parsed
    }
    catch {
      // ignore non-JSON lines
    }
  }
  return undefined
}

/**
出力 PPTX の `ppt/slides/slideN.xml` の件数。
*/
async function slideCountOf(pptxPath: string): Promise<number> {
  const reader = await new YauzlYazlPptxArchive().read(pptxPath)
  try {
    let count = 0
    for await (const entry of reader.entries()) {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(entry.part)) count++
    }
    return count
  }
  finally {
    await reader.close()
  }
}

beforeAll(() => {
  if (!existsSync(CLI_DIST)) {
    throw new Error(`cli dist が存在しません: ${CLI_DIST}\n先に \`npm run build\` を実行してください`)
  }
})

afterAll(() => {
  if (temporaryRoot() && existsSync(temporaryRoot())) {
    rmSync(temporaryRoot(), { recursive: true, force: true })
  }
})

afterEach(() => {
  // fixture は元位置で実行するため、staging artifact を都度 cleanup する。Chromium と HTTP server（port=0）は subprocess 終了時に OS が回収する。
  for (const entry of FIXTURE_STAGING_PATHS) {
    const target = path.join(FIXTURE_DIR, entry)
    if (existsSync(target)) {
      rmSync(target, { recursive: true, force: true })
    }
  }
})

describe('Issue #491 — slidev-to-pptx in-process pipeline smoke', () => {
  it('`cli/dist/` 配下の `.js` に、旧い子プロセス方式の `convert-slidev-to-pptx` が含まれない', async () => {
    // 旧 sub-package は撤去済みなので、dist の任意の .js に "convert-slidev-to-pptx" の痕跡が残ればリグレッションとみなす。
    // per-file 出力のため、commands/*.js / infra/**/*.js を walk する。
    await explains('ビルド成果物のテストです。`cli/dist/` 配下のすべての `.js` を読んだ場合に、旧い子プロセス方式の名前 `convert-slidev-to-pptx` を含むファイルが存在しないことを確認します。')
    const distributionRoot = givenStepSync('dist のルートがある', () => path.dirname(CLI_DIST))
    const offenders = whenStepSync('dist 配下の .js から旧い名前を探す', () => {
      const found: string[] = []
      for (const file of walkJsFiles(distributionRoot)) {
        if (readFileSync(file, 'utf8').includes('convert-slidev-to-pptx')) {
          found.push(path.relative(distributionRoot, file))
        }
      }
      return found
    })
    thenStepSync('旧い名前を含むファイルが無い', () => {
      expect(offenders).toEqual([])
    })
  })

  it('最小の Slidev のプロジェクトを `slide_convert` すると、PPTX を生成する (Chromium 必須)', { timeout: 240_000 }, async (context) => {
    await explains('`slide_convert` の実際の Chromium での変換のテストです。最小の Slidev のプロジェクトを変換した場合に、終了コード 0 で PPTX を書き出し、開始と完了のイベントと所要時間を出力し、1 枚目のスライドを含むことを確認します。')
    if (!isChromiumCached()) context.skip(CHROMIUM_SKIP_NOTE)

    // fixture は元位置で実行する（tmp コピーは pnpm hoist された @slidev/theme-default を解決できない）。
    const projectDirectory = givenStepSync('元位置の最小の Slidev のプロジェクトがある', () => FIXTURE_DIR)

    const outputPath = temporaryRoot('test.pptx')
    const converted = await whenStep('最小の Slidev のプロジェクトを slide convert で変換する', async () => {
      const result = spawnToolSync(['slide', 'convert', projectDirectory, '--out', outputPath, '--json'], {
        encoding: 'utf8',
        timeout: 240_000,
      })
      // Phase 2/3 (merge + post-process) の完結は、出力 PPTX のパーツで確かめる。
      const archive = new YauzlYazlPptxArchive()
      const reader = await archive.read(outputPath)
      try {
        const names: string[] = []
        let slide1Buffer: Buffer | undefined
        for await (const entry of reader.entries()) {
          names.push(entry.part)
          if (entry.part === 'ppt/slides/slide1.xml') {
            slide1Buffer = await entry.read()
          }
        }
        return { result, allEntries: names, slide1Buffer }
      }
      finally {
        await reader.close()
      }
    })
    await attachFile('変換した PPTX', outputPath)

    const { result, allEntries, slide1Buffer } = converted
    thenStepSync('終了コード 0 で、10000 バイトを超える PPTX を書き出す', () => {
      expect(result.status).toBe(0)
      expect(existsSync(outputPath)).toBe(true)
      expect(statSync(outputPath).size).toBeGreaterThan(10_000)
    })
    thenStepSync('done の event が所要時間の内訳を持ち、変換方式が期待の方式を示す', () => {
      const events: JsonEvent[] = []
      for (const line of result.stdout.trim().split('\n')) {
        if (line === '') continue
        try {
          const parsed: unknown = JSON.parse(line)
          if (isJsonEvent(parsed)) events.push(parsed)
        }
        catch {
          // ignore non-JSON lines
        }
      }
      const doneIndex = events.map(event => event.event).filter(Boolean).indexOf('slide.convert.done')
      expect(doneIndex).toBeGreaterThanOrEqual(0)
      // eslint-disable-next-line security/detect-object-injection -- doneIndex は indexOf 戻り値
      const doneEvent = events[doneIndex]
      // timings payload: scan / phase1 / phase2 が positive で、perSlide が array。
      expect(doneEvent?.timings).toBeDefined()
      expect(doneEvent?.timings?.scan).toBeGreaterThan(0)
      expect(doneEvent?.timings?.phase1).toBeGreaterThan(0)
      // phase2 は cli 側 merge に委譲するため、pipeline 内 phase2 timing は実体小さい
      expect(doneEvent?.timings?.phase2).toBeGreaterThanOrEqual(0)
      expect(Array.isArray(doneEvent?.timings?.perSlide)).toBe(true)
      // 変換方式の assert（#1147）: 既定は 1 パス方式、PECOTV_SINGLE_PASS=0 なら現行の方式で変換している
      expectConvertRouteFromEnvironment(doneEvent)
    })
    thenStepSync('PPTX にスライドと presentation.xml のパーツがあり、1 枚目に post-process の痕跡がある', () => {
      const slideEntries = allEntries.filter(part => /^ppt\/slides\/slide\d+\.xml$/.test(part))
      expect(slideEntries.length).toBeGreaterThanOrEqual(1)
      expect(slideEntries).toContain('ppt/slides/slide1.xml')
      expect(allEntries).toContain('ppt/presentation.xml')

      // post-process の痕跡: AlternateContent ブロック、または morph/fade transition。
      expect(slide1Buffer).toBeDefined()
      if (slide1Buffer === undefined) return
      const slide1Xml = slide1Buffer.toString('utf8')
      const document_ = new XmldomXmlEngine().parse(slide1Buffer)
      const ns = { mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006' }
      const acBlocks = document_.selectNodes('//mc:AlternateContent', ns)
      const isXmlHasTransitionTrace = /mc:AlternateContent|<p:transition|<p159:morph|fade/i.test(slide1Xml)
      expect(acBlocks.length > 0 || isXmlHasTransitionTrace).toBe(true)
    })
  })

  it('`--no-single-pass` は環境変数にかかわらず、ステップごとの方式で全体を変換する', { timeout: 240_000 }, async (context) => {
    await explains('`--no-single-pass` のテストです。環境変数 `PECOTV_SINGLE_PASS` が 1 の場合でも、ステップごとの方式で全ステップを変換し、`timings` に `singlePass` が含まれず、警告が出ないことを確認します。')
    if (!isChromiumCached()) context.skip(CHROMIUM_SKIP_NOTE)

    const outputPath = temporaryRoot('no-single-pass.pptx')
    const environment = givenStepSync('環境変数 PECOTV_SINGLE_PASS が 1 の環境がある', () => ({ ...process.env, PECOTV_SINGLE_PASS: '1' }))
    const converted = await whenStep('環境変数が 1 のまま --no-single-pass で変換する', async () => {
      // option が env より優先することも同時に見る
      const result = spawnToolSync(['slide', 'convert', FIXTURE_DIR, '--out', outputPath, '--json', '--no-single-pass'], {
        env: environment,
        encoding: 'utf8',
        timeout: 240_000,
      })
      return { result, slideCount: await slideCountOf(outputPath) }
    })
    await attachFile('変換した PPTX', outputPath)

    const doneEvent = doneEventOf(converted.result.stdout)
    thenStepSync('終了コード 0 で、1 パス方式の情報と警告が無い', () => {
      expect(converted.result.status).toBe(0)
      expect(doneEvent).toBeDefined()
      expect(doneEvent?.timings).not.toHaveProperty('singlePass')
      expect(singlePassFallbackWarnings(doneEvent)).toStrictEqual([])
    })
    thenStepSync('全ステップをステップごとに変換し、PPTX のスライド数がステップ数と一致する', () => {
      // 全ステップを実際に変換した run であること（staging は afterEach で消えるため全 miss になる）
      expect(doneEvent?.cache?.misses).toBe(FIXTURE_STEP_COUNT)
      const perSlide = doneEvent?.timings?.perSlide ?? []
      expect(perSlide).toHaveLength(FIXTURE_STEP_COUNT)
      // 現行の方式はステップごとにページを開くため goto に実際の値が入る（1 パス方式では 0）
      for (const entry of perSlide) expect(entry.phases?.goto).toBeGreaterThan(0)
      expect(converted.slideCount).toBe(FIXTURE_STEP_COUNT)
    })
  })

  it('印刷用のルートがない deck では、1 パス方式をすぐにやめて警告を 1 件出し、ステップごとの方式で変換する', { timeout: 240_000 }, async (context) => {
    await explains('1 パス方式の退避のテストです。印刷用のルートを持たない deck を変換した場合に、1 パス方式をすぐにやめ、警告を 1 件出して、ステップごとの方式で全ステップを変換することを確認します。')
    if (!isChromiumCached()) context.skip(CHROMIUM_SKIP_NOTE)

    // fixture を tmp へ複製し、print ルートを有効にする vite 設定を除く（未同期の旧 deck 相当）。
    // 依存は plugin-root の node_modules への絶対 symlink で引く（tmp からは解決できない）。
    const projectDirectory = temporaryRoot('no-print-route-deck')
    givenStepSync('印刷用のルートを有効にする vite 設定を除いたデッキがある', () => {
      cpSync(FIXTURE_DIR, projectDirectory, {
        recursive: true,
        filter: source => !['node_modules', ...FIXTURE_STAGING_PATHS].includes(path.relative(FIXTURE_DIR, source)),
      })
      for (const entry of readdirSync(projectDirectory)) {
        if (/^vite\.config\.[cm]?[jt]s$/.test(entry)) rmSync(path.join(projectDirectory, entry))
      }
      symlinkSync(path.join(PLUGIN_ROOT, '..', '..', 'node_modules'), path.join(projectDirectory, 'node_modules'), 'dir')
    })

    // 既定（1 パス方式）を試みさせるため、外側の PECOTV_SINGLE_PASS は引き継がない
    const environment = { ...process.env }
    Reflect.deleteProperty(environment, 'PECOTV_SINGLE_PASS')
    const outputPath = temporaryRoot('no-print-route.pptx')
    const converted = await whenStep('印刷用のルートが無いデッキを既定の方式で変換する', async () => {
      const result = spawnToolSync(['slide', 'convert', projectDirectory, '--out', outputPath, '--json'], {
        env: environment,
        encoding: 'utf8',
        timeout: 240_000,
      })
      return { result, slideCount: await slideCountOf(outputPath) }
    })
    await attachFile('変換した PPTX', outputPath)

    const doneEvent = doneEventOf(converted.result.stdout)
    thenStepSync('終了コード 0 で、退避の警告が 1 件で slide_sync を案内する', () => {
      expect(converted.result.status).toBe(0)
      expect(doneEvent).toBeDefined()
      // 退避はグループ数（K）でなく run 全体で 1 回。対処（slide_sync）を案内する
      const fallbackWarnings = singlePassFallbackWarnings(doneEvent)
      expect(fallbackWarnings).toHaveLength(1)
      expect(fallbackWarnings[0]).toContain('the deck build has no print route')
      expect(fallbackWarnings[0]).toContain('slide_sync')
    })
    thenStepSync('退避の種類が printRouteMissing で、判定が即時で、全ステップのスライドを出力する', () => {
      expect(doneEvent?.timings?.singlePass).toHaveProperty('kind', 'printRouteMissing')
      expect(doneEvent?.timings?.singlePass).toHaveProperty('fallback', 'the deck build has no print route')
      // `#page-root` の出現で即時に判定する。判定の時間切れ（5 s）を待つ形に戻る退行を弾く
      const singlePass = doneEvent?.timings?.singlePass
      const detectMs = typeof singlePass === 'object' && singlePass !== null && 'detectMs' in singlePass ? singlePass.detectMs : undefined
      expect(detectMs).toBeTypeOf('number')
      expect(detectMs).toBeLessThan(CONTAINER_APPEAR_TIMEOUT_MS)
      expect(converted.slideCount).toBe(FIXTURE_STEP_COUNT)
    })
  })
})
