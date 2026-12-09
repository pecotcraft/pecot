// Issue #971 — routerMode: hash のデッキを変換する e2e（`pnpm test:e2e` のみ）。
// hash の URL を pathname / searchParams だけで解析すると、stepIndex が衝突する。
// そのため、`ppt/slides/slideN.xml` の件数と各 slideN.xml の固有文字列の分布で見る。
// CLI の full scan がビルドした dist を使い回して convertToPptx を直接呼び、onlySteps / onlySlide の URL 組み立ても確かめる。

/* eslint-disable security/detect-non-literal-fs-filename */
/* eslint-disable vitest/no-disabled-tests -- context.skip() は Chromium 未 install 時の実行時 skip。
   恒久的に無効化したテストではない */
import type { SpawnSyncOptionsWithStringEncoding } from 'node:child_process'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Logger } from '../../src/domain/slidev-to-pptx/logger.js'
import type { PipelineConfig } from '../../src/domain/slidev-to-pptx/config.js'
import { convertToPptx } from '../../src/infra/slidev-to-pptx/pipeline.js'
import { YauzlYazlPptxArchive } from '../../src/infra/pptx-ooxml/archive.js'
import { attachFile } from '../_helpers/attach.js'
import { formatOutputTails, spawnToolSync } from '../_helpers/pecotv-e2e-run.js'
import { expectConvertRouteFromEnvironment } from '../_helpers/single-pass-route.js'
import { compareStrings } from '../../src/domain/_shared/compare-strings.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

const HERE = import.meta.dirname
const CLI_ROOT = path.resolve(HERE, '..', '..')
const CLI_DIST = path.join(CLI_ROOT, 'dist', 'main.js')
// fixture は元位置で実行する（tmp コピーは pnpm hoist された deps を解決できない）。
// この fixture を書き換え・掃除するのは本ファイルだけにする（共有すると並列実行で一方の cleanup が他方の成果物を消す。新規 e2e は専用 fixture を使う）。
const FIXTURE_DIR = path.join(CLI_ROOT, 'tests', 'fixtures', 'hash-slidev')
const FIXTURE_DIST = path.join(FIXTURE_DIR, 'dist')
// staging artifact は beforeAll / afterAll で消す（afterEach だと full scan の dist が失われ再ビルドになる）。
// `pptx/cache` が残ると full scan がキャッシュに当たって変換せず、変換を前提にした確認が落ちる。
const FIXTURE_STAGING_PATHS: readonly string[] = ['dist', 'pptx', 'index.html']

function removeFixtureStaging(): void {
  for (const entry of FIXTURE_STAGING_PATHS) {
    rmSync(path.join(FIXTURE_DIR, entry), { recursive: true, force: true })
  }
}

// fixture の 3 スライド + スライド 2 の click 1 段。ArrowRight 走査で 4 ステップになる。
const EXPECTED_STEP_KEYS: readonly string[] = ['1', '2', '2/1', '3']

// fixture の各スライド見出し。空白除去した形で slideN.xml のテキストと比べる
// （PPTX のテキストは複数の `<a:t>` run に割れることがあるため）。
const SLIDE_MARKERS = { one: 'HashOne', two: 'HashTwo', three: 'HashThree' } satisfies Readonly<Record<string, string>>

const temporaryRoot = useTemporaryDirectory('pecotv-971-hash-', { hook: 'all' })

function isChromiumCached(): boolean {
  // Playwright は PLAYWRIGHT_BROWSERS_PATH が指す場所へ install する。未設定時のみ
  // 既定の ~/.cache/ms-playwright を見る。
  const cacheRoot = process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? path.join(homedir(), '.cache', 'ms-playwright')
  return existsSync(cacheRoot) && readdirSync(cacheRoot).some(entry => entry.startsWith('chromium-'))
}

const CHROMIUM_SKIP_NOTE
  = 'Playwright Chromium 未 install（`pnpm --filter @pecot/pecotv-cli exec playwright install chromium`）'

interface DoneEvent {
  readonly event?: string
  readonly errors?: readonly unknown[]
  readonly warnings?: readonly string[]
  readonly timings?: Readonly<{
    readonly perSlide?: readonly Readonly<{ key: string }>[]
    readonly singlePass?: unknown
  }>
}

function parseJsonEvents(stdout: string): DoneEvent[] {
  const events: DoneEvent[] = []
  for (const line of stdout.trim().split('\n')) {
    if (line === '') continue
    try {
      const parsed: unknown = JSON.parse(line)
      if (typeof parsed === 'object' && parsed !== null) events.push(parsed)
    }
    catch {
      // ignore non-JSON lines
    }
  }
  return events
}

function discardLog(): void {
  // 変換ログは e2e の出力を埋めるだけなので捨てる
}

/**
info ログを配列に溜める Logger。ルータ判定の結果を assert するために使う。
*/
function capturingLogger(): { logger: Logger, infos: string[] } {
  const infos: string[] = []
  const logger: Logger = {
    info: (...arguments_) => { infos.push(arguments_.map(String).join(' ')) },
    verbose: discardLog,
    debug: discardLog,
    warn: discardLog,
    error: discardLog,
  }
  return { logger, infos }
}

function programmaticConfig(outputDirectory: string): PipelineConfig {
  return {
    presDir: FIXTURE_DIR,
    templatePath: FIXTURE_DIST,
    outputDir: outputDirectory,
    slidePrefix: 'slide-',
    port: 0,
    // eslint-disable-next-line unicorn/no-null -- onlySlide 未指定は null で表す (PipelineConfig の仕様)
    onlySlide: null,
    concurrency: 2,
    logLevel: 'normal',
    skipPostprocess: true,
  }
}

/**
PPTX の各 `ppt/slides/slideN.xml` について、`<a:t>` run を連結し空白を除いた
テキストを返す。part 名の連番順にソートして返す。
*/
async function slideTexts(pptxPath: string): Promise<string[]> {
  const archive = new YauzlYazlPptxArchive()
  const reader = await archive.read(pptxPath)
  try {
    const parts: { index: number, text: string }[] = []
    for await (const entry of reader.entries()) {
      const matched = /^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.part)
      if (!matched) continue
      const buffer = await entry.read()
      const xml = buffer.toString('utf8')
      const runs = xml.matchAll(/<a:t>([^<]*)<\/a:t>/g).map(m => m[1] ?? '').toArray()
      parts.push({ index: Number(matched[1]), text: runs.join('').replaceAll(/\s+/g, '') })
    }
    return parts.toSorted((a, b) => a.index - b.index).map(part => part.text)
  }
  finally {
    await reader.close()
  }
}

function stepPptxPath(slidesDirectory: string, stepIndex: number): string {
  return path.join(slidesDirectory, `slide-${stepIndex.toString()}.pptx`)
}

async function attachSteps(slidesDirectory: string, stepIndexes: readonly number[]): Promise<void> {
  for (const stepIndex of stepIndexes) {
    await attachFile(`ステップ ${stepIndex.toString()} の PPTX`, stepPptxPath(slidesDirectory, stepIndex))
  }
}

/**
単一ステップの PPTX（Phase 1 出力）のテキスト。
*/
async function stepText(slidesDirectory: string, stepIndex: number): Promise<string> {
  const pptxPath = stepPptxPath(slidesDirectory, stepIndex)
  if (!existsSync(pptxPath)) throw new Error(`${pptxPath} が生成されていません`)
  const texts = await slideTexts(pptxPath)
  return texts.join('')
}

/**
full scan がビルドした dist を後続テストが使えることを保証する。
*/
function requireFixtureDistribution(): void {
  if (!existsSync(FIXTURE_DIST)) {
    throw new Error(
      `fixture の dist が存在しません: ${FIXTURE_DIST}\n`
      + '先行する full scan テストがビルドを残していません（単体実行なら full scan と同時に実行してください）',
    )
  }
}

beforeAll(() => {
  if (!existsSync(CLI_DIST)) {
    throw new Error(`cli dist が存在しません: ${CLI_DIST}\n先に \`npm run build\` を実行してください`)
  }
  removeFixtureStaging()
})

afterAll(() => {
  if (temporaryRoot() && existsSync(temporaryRoot())) {
    rmSync(temporaryRoot(), { recursive: true, force: true })
  }
  removeFixtureStaging()
})

describe('Issue #971 — routerMode: hash デッキの PPTX 変換', () => {
  it('全走査で変換すると、すべてのステップを個別のスライドとして出力する', { timeout: 240_000 }, async (context) => {
    await explains('`routerMode: hash` の deck の変換のテストです。全ステップを走査して変換した場合に、終了コード 0 でエラーがなく、すべてのステップが個別のスライドとして出力されることを確認します。')
    if (!isChromiumCached()) context.skip(CHROMIUM_SKIP_NOTE)

    const outputPath = temporaryRoot('hash.pptx')
    const spawnOptions = givenStepSync('hash デッキの全走査変換の起動オプションがある', () => ({
      encoding: 'utf8',
      timeout: 240_000,
      maxBuffer: 64 * 1024 * 1024,
    } satisfies SpawnSyncOptionsWithStringEncoding))
    const converted = await whenStep('hash デッキを全走査で変換する', async () => {
      const result = spawnToolSync(['slide', 'convert', FIXTURE_DIR, '--out', outputPath, '--json'], spawnOptions)
      return { result, texts: existsSync(outputPath) ? await slideTexts(outputPath) : [] }
    })
    await attachFile('変換した PPTX', outputPath)

    const { result, texts } = converted
    const stdout = typeof result.stdout === 'string' ? result.stdout : ''
    const stderr = typeof result.stderr === 'string' ? result.stderr : ''
    // 異常終了は一次情報（--json の失敗理由が載る stdout と stderr）が無いと原因を特定できない。
    if (result.status !== 0) {
      console.error(
        `[hash-router] slide convert 失敗: exit=${String(result.status)}\n`
        + formatOutputTails(stdout, stderr),
      )
    }
    thenStepSync('終了コード 0 で PPTX を書き出し、エラー無しで、すべてのステップの鍵が載る', () => {
      expect(result.status).toBe(0)
      expect(existsSync(outputPath)).toBe(true)

      const found = parseJsonEvents(stdout).find(event => event.event === 'slide.convert.done')
      expect(found).toBeDefined()
      expect(found?.errors).toStrictEqual([])
      // 変換方式の assert（#1147）: hash ルータのデッキも、既定は 1 パス方式（print ルート）で変換する。
      expectConvertRouteFromEnvironment(found)
      const stepKeys = (found?.timings?.perSlide ?? []).map(entry => entry.key)
      expect(stepKeys.toSorted(compareStrings)).toStrictEqual([...EXPECTED_STEP_KEYS].toSorted(compareStrings))
    })
    thenStepSync('スライド数がステップ数と一致し、見出しが slide 1 を 1 枚、slide 2 を 2 枚、slide 3 を 1 枚含む', () => {
      // hash の解析に失敗すると、stepIndex が全件衝突して 1 枚にまとまるため、ここが直接の検出点になる。
      expect(texts).toHaveLength(EXPECTED_STEP_KEYS.length)
      // 件数だけでは「4 枚とも中身はスライド 1」を見逃す。fixture の見出しの分布で中身を確かめる。
      expect(texts.filter(text => text.includes(SLIDE_MARKERS.one))).toHaveLength(1)
      expect(texts.filter(text => text.includes(SLIDE_MARKERS.two))).toHaveLength(2)
      expect(texts.filter(text => text.includes(SLIDE_MARKERS.three))).toHaveLength(1)
    })
  })

  it('`onlySteps` を指定すると、指定したスライドだけを hash の URL で変換する', { timeout: 240_000 }, async (context) => {
    await explains('`onlySteps` を指定した変換のテストです。2 番目と 3 番目のステップだけを指定した場合に、その 2 枚だけを変換し、各スライドの本文に対応する目印が含まれることを確認します。')
    if (!isChromiumCached()) context.skip(CHROMIUM_SKIP_NOTE)
    requireFixtureDistribution()

    const { logger, infos } = givenStepSync('ログを集めるロガーがある', () => capturingLogger())
    const converted = await whenStep('onlySteps で 2 番目と 3 番目のステップを変換する', async () => {
      const result = await convertToPptx(
        { ...programmaticConfig(temporaryRoot('only-steps')), onlySteps: [2, 3] },
        { logger },
      )
      // stepIndex = slideNumber * 100（clickStep null）。ファイル名だけでなく中身も確認する。
      return {
        result,
        secondText: await stepText(result.slidesDirectory, 200),
        thirdText: await stepText(result.slidesDirectory, 300),
      }
    })
    await attachSteps(converted.result.slidesDirectory, [200, 300])

    thenStepSync('hash ルータと判定され、2 ステップの鍵が載り、各ステップが指定したスライドの見出しを含む', () => {
      const { result, secondText, thirdText } = converted
      expect(infos).toContain('router detection: router=hash')
      expect(result.errors).toStrictEqual([])
      expect(result.slideCount).toBe(2)
      expect(Object.keys(result.timing.perSlide).toSorted(compareStrings)).toStrictEqual(['2', '3'])
      expect(secondText).toContain(SLIDE_MARKERS.two)
      expect(thirdText).toContain(SLIDE_MARKERS.three)
    })
  })

  it('`onlySlide` を指定すると、クリックの段を走査して、そのスライドの全ステップを変換する', { timeout: 240_000 }, async (context) => {
    await explains('`onlySlide` を指定した変換のテストです。スライド 2 だけを指定し、クリックの位置を指定しない場合に、クリックの段を走査して、そのスライドの 2 つのステップを変換することを確認します。')
    if (!isChromiumCached()) context.skip(CHROMIUM_SKIP_NOTE)
    requireFixtureDistribution()

    const { logger, infos } = givenStepSync('ログを集めるロガーがある', () => capturingLogger())
    const converted = await whenStep('onlySlide でスライド 2 だけを変換する', async () => {
      const result = await convertToPptx(
        // eslint-disable-next-line unicorn/no-null -- OnlySlideSpec.click は click 未指定を null で表す
        { ...programmaticConfig(temporaryRoot('only-slide')), onlySlide: { slide: 2, click: null } },
        { logger },
      )
      // clickStep null → 200、clickStep 1 → 201。どちらもスライド 2 の中身であること。
      return {
        result,
        beforeClickText: await stepText(result.slidesDirectory, 200),
        afterClickText: await stepText(result.slidesDirectory, 201),
      }
    })
    await attachSteps(converted.result.slidesDirectory, [200, 201])

    thenStepSync('hash ルータと判定され、クリック前後の 2 ステップの鍵が載り、どちらもスライド 2 の見出しを含む', () => {
      const { result, beforeClickText, afterClickText } = converted
      expect(infos).toContain('router detection: router=hash')
      expect(result.errors).toStrictEqual([])
      // fixture のスライド 2 は v-click 1 段。走査で `2` と `2/1` の 2 ステップになる。
      expect(Object.keys(result.timing.perSlide).toSorted(compareStrings)).toStrictEqual(['2', '2/1'])
      expect(result.slideCount).toBe(2)
      expect(beforeClickText).toContain(SLIDE_MARKERS.two)
      expect(afterClickText).toContain(SLIDE_MARKERS.two)
    })
  })
})
