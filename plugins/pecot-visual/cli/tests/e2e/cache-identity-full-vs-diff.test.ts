// 実 Chromium で「差分変換の出力 = 全変換の出力」を検証する（キャッシュ論理は slide-convert.test.ts 側）。基準は `pptx/cache` の削除で作る（`--no-cache` だと不具合が両側を汚して恒真になる）。
// PECOTV_CACHE_IDENTITY_A / _B を両方与えると、変換せずその 2 ファイルだけを比較する。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { isBrowserReady } from '../_helpers/browser-ready.js'
import {
  assertCliBuilt,
  createPecotvRunner,
  lastEvent,
  missKeysOf,
  createFixtureThemeSpec,
} from '../_helpers/pecotv-e2e-run.js'
import { SLIDE_COUNT, deckMarkdown, resolveExternalPair } from '../_helpers/cache-identity.js'
import { expectConvertRouteFromEnvironment } from '../_helpers/single-pass-route.js'
import {
  diffPptxSnapshots,
  expectPptxOutputsEquivalent,
  slidesInOrder,
  valuesOf,
  type PptxSnapshot,
} from '../_helpers/pptx-compare.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, step, stepSync, thenStep, thenStepSync, whenStepSync } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 27.6s を切り上げて 130s（最も重い CUJ のため）。
const DURATION_CEILING_MS = durationCeilingMs(130_000)

const EDITED_SLIDE_KEY = '2'

const externalPair = resolveExternalPair()

const temporaryRoot = useTemporaryDirectory('pecotv-cache-identity-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'cache-identity/full-vs-diff',
  // 本ファイルの CUJ はすべて exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

/**
差分行のうち `ppt/media/` のものだけを part 名の集合にする。
*/
function differingMediaParts(
  left: Readonly<PptxSnapshot>,
  right: Readonly<PptxSnapshot>,
): ReadonlySet<string> {
  return new Set(
    diffPptxSnapshots(left, right)
      .filter(line => line.startsWith('ppt/media/'))
      .map(line => line.split(':', 1)[0] ?? ''),
  )
}

// 外部から渡された 2 つの pptx を同じ観点で比べる。実デッキは画像のみのスライドが混じるため、退化の判定はデッキ単位へ緩める。
async function compareExternalPair(pair: NonNullable<typeof externalPair>): Promise<void> {
  await attachFile('比較した PPTX（A）', pair.a)
  await attachFile('比較した PPTX（B）', pair.b)
  await step('外部の 2 つの PPTX を比べる', async () => {
    await expectPptxOutputsEquivalent(pair.a, pair.b, {
      degeneracyGate: 'deck',
      mediaComparison: 'dimensions',
    })
  })
}

beforeAll(() => {
  // 外部 pptx モードは変換しないので、dist と Chromium のどちらも要らない。
  if (externalPair === undefined) assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

// Chromium cache 不在なら skip する。golden-path と違い install は試みない（4 回の変換で既に重く、cold ダウンロードの時間が読めないため）。
const isChromiumReady = await isBrowserReady()

describe.skipIf(externalPair === undefined && !isChromiumReady)('CUJ: 差分変換の出力 = 全変換の出力', () => {
  it('中央 1 枚を編集した差分変換の PPTX が、全変換の PPTX と XPath で抽出した値の水準で一致する', async () => {
    await explains('スライド変換のキャッシュの同一性のテストです。実際の Chromium で 1 枚だけ編集して差分変換した PPTX が、キャッシュなしの全変換の PPTX と、抽出した値の水準で一致することを確認します。')
    if (externalPair !== undefined) {
      await compareExternalPair(externalPair)
      return
    }

    const itT0 = performance.now()
    const projectDirectory = temporaryRoot('cache-identity-deck')
    const slidesPath = path.join(projectDirectory, 'slides.md')
    const cacheDirectory = path.join(projectDirectory, 'pptx', 'cache')
    const warmOut = temporaryRoot('identity-warm.pptx')
    const diffOut = temporaryRoot('identity-diff.pptx')
    const fullOut = temporaryRoot('identity-full.pptx')
    const controlOut = temporaryRoot('identity-full-control.pptx')
    const convertArguments = (out: string): readonly string[] =>
      ['slide', 'convert', projectDirectory, '--out', out, '--json']

    // 追跡下の fixture を書き換えると異常終了時に dirty が残るため、mkdtemp 配下へ `slide create` して slides.md を差し替える。
    const themeSpec = createFixtureThemeSpec(temporaryRoot('theme'))
    const created = givenStepSync('キャッシュ同一性の検証用デッキを作った', () =>
      runPecotv('create', ['slide', 'create', projectDirectory, '--theme', themeSpec]))
    givenStepSync('2 枚目が初版の見出しになっている', () => {
      writeFileSync(slidesPath, deckMarkdown('# キャッシュ同一性 2 枚目（初版）'))
    })

    // 1. 初回変換（キャッシュ生成）
    const warm = givenStepSync('初回変換でキャッシュを作った', () => runPecotv('warm', convertArguments(warmOut)))

    // 2. 中央 1 枚だけ編集 → 差分変換（hit + miss 混在）
    givenStepSync('slides.md の中央 1 枚が改訂に書き換わっている', () => {
      writeFileSync(slidesPath, deckMarkdown('# キャッシュ同一性 2 枚目（改訂）'))
    })
    const diff = whenStepSync('差分変換する', () => runPecotv('diff', convertArguments(diffOut)))
    await attachFile('差分変換の PPTX', diffOut)
    thenStepSync('検証用デッキの作成が成功し、初回変換が全 miss になる', () => {
      expect(created.status).toBe(0)
      expect(warm.status).toBe(0)
      const warmDone = lastEvent(warm.stdout, 'slide.convert.done')
      expect(warmDone?.cache).toMatchObject({ enabled: true, hits: 0, misses: SLIDE_COUNT })
      // 方式 assert（#1147）: 全変換・差分変換とも、env が決める方式で変換している。
      // 差分変換は miss の 1 ステップだけを、1 パス方式に渡す。
      expectConvertRouteFromEnvironment(warmDone)
    })
    thenStepSync('差分変換が hit と miss の混在になる', () => {
      expect(diff.status).toBe(0)
      const diffDone = lastEvent(diff.stdout, 'slide.convert.done')
      // 通知なしに全 miss へ降格すると全変換 run と同モードになり、比較が通っても同一性を検証したことにならないため、差分方式であることを assert する。
      expect(diffDone?.cache).toMatchObject({ enabled: true, hits: SLIDE_COUNT - 1, misses: 1 })
      expect(missKeysOf(diffDone)).toStrictEqual([EDITED_SLIDE_KEY])
      expectConvertRouteFromEnvironment(diffDone)
    })

    // 3・4. 基準の全変換と対照の全変換は、差分変換の出力を比べるための観測として Then の中で動かす。
    await thenStep('差分変換の PPTX が、全変換の PPTX と抽出した値の水準で一致する', async () => {
      // 3. キャッシュを消して同一ソースを全変換（基準に --no-cache は使わない。冒頭コメント参照）
      stepSync('キャッシュを削除する', () => {
        rmSync(cacheDirectory, { recursive: true, force: true })
      })
      expect(existsSync(cacheDirectory)).toBe(false)
      const full = stepSync('同じソースを全変換する', () => runPecotv('full', convertArguments(fullOut)))
      await attachFile('全変換の PPTX', fullOut)
      expect(full.status).toBe(0)
      const fullDone = lastEvent(full.stdout, 'slide.convert.done')
      expect(fullDone?.cache).toMatchObject({ enabled: true, hits: 0, misses: SLIDE_COUNT })
      expectConvertRouteFromEnvironment(fullDone)

      // 4. 対照: もう一度キャッシュ無しで全変換する。
      //    ここで出る差分は実変換の非決定性を示し、キャッシュのリグレッションと区別するための基準になる。
      stepSync('対照のためにキャッシュを削除する', () => {
        rmSync(cacheDirectory, { recursive: true, force: true })
      })
      const control = stepSync('対照として全変換する', () => runPecotv('full-control', convertArguments(controlOut)))
      expect(control.status).toBe(0)
      expect(lastEvent(control.stdout, 'slide.convert.done')?.cache).toMatchObject({ enabled: true, hits: 0, misses: SLIDE_COUNT })

      // 対照の一致を先に確認する。
      // ここで落ちるなら実変換自体は非決定的で、本判定の差分をキャッシュ欠陥と言い切れない。
      const unstableMediaParts = await step('全変換どうしの PPTX を比べる', async () => {
        const controlPair = await expectPptxOutputsEquivalent(fullOut, controlOut, {
          expectedSlideCount: SLIDE_COUNT,
          mediaComparison: 'dimensions',
        })
        return differingMediaParts(controlPair.a, controlPair.b)
      })
      console.info(`[cache-identity/full-vs-diff] 対照で内容が揺れた media part: ${String(unstableMediaParts.size)} 件`)

      // 本判定。退化検知（枚数一致・抽出値非空・media 非 0）は比較ヘルパの絶対値の判定が担う。
      const judgedPair = await step('全変換と差分変換の PPTX を比べる', () =>
        expectPptxOutputsEquivalent(fullOut, diffOut, {
          expectedSlideCount: SLIDE_COUNT,
          mediaComparison: 'dimensions',
        }))
      // media のバイト差は「対照でも揺れた part」だけを許容する。
      // 決定論的な環境では対照が空集合になるので、キャッシュ経由の変換にはバイト一致まで要求される。
      const judgedMediaParts = [...differingMediaParts(judgedPair.a, judgedPair.b)]
      expect(judgedMediaParts.filter(part => !unstableMediaParts.has(part))).toStrictEqual([])

      // 編集内容が両出力に実際に反映されていること（キャッシュ由来の旧本文が残らない）
      const diffTexts = slidesInOrder(judgedPair.b).flatMap(slide => valuesOf(slide, 'text')).join('\n')
      expect(diffTexts).toContain('改訂')
      expect(diffTexts).not.toContain('初版')
      expect(readFileSync(slidesPath, 'utf8')).toContain('改訂')
    })

    thenStepSync('全変換・差分変換の合計時間が上限以内に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[cache-identity/full-vs-diff] 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(DURATION_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(DURATION_CEILING_MS)
    })
  }, 660_000)
})
