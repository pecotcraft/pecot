// `--no-cache` が全 miss になり、保存は動いて次の run が全ヒットになることを、実 Chromium で確かめる。
// 対になる差分 = 全変換の検証は cache-identity-full-vs-diff.test.ts（別ファイルで並列に動かす）。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, rmSync, writeFileSync } from 'node:fs'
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
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 17.3s にマージン 4.4 倍を取り 80s へ切り上げ（vitest.e2e.config.ts の maxWorkers 構成）。
const NO_CACHE_DURATION_CEILING_MS = durationCeilingMs(80_000)

const externalPair = resolveExternalPair()

const temporaryRoot = useTemporaryDirectory('pecotv-no-cache-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'cache-identity/no-cache',
  // 本ファイルの CUJ はすべて exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

beforeAll(() => {
  // 外部 pptx モードでは describe が全 skip され、変換しないので dist を要求しない。
  // cache-identity-full-vs-diff.test.ts の beforeAll と対称。
  if (externalPair === undefined) assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

// Chromium cache 不在環境では skip する（cache-identity-full-vs-diff.test.ts と同じ方針）。
const isChromiumReady = await isBrowserReady()

describe.skipIf(externalPair !== undefined || !isChromiumReady)('CUJ: --no-cache', () => {
  it('キャッシュが温まっていても、`--no-cache` を指定すると全ステップを変換する', async () => {
    await explains('`--no-cache` を指定したスライド変換のテストです。キャッシュが温まっていても、全スライドを変換し、キャッシュを読まない結果として `enabled` が `false`・`invalidated` が `none` になることを確認します。')
    const itT0 = performance.now()
    const projectDirectory = temporaryRoot('no-cache-deck')
    const slidesPath = path.join(projectDirectory, 'slides.md')
    const warmOut = temporaryRoot('no-cache-warm.pptx')
    const noCacheOut = temporaryRoot('no-cache-run.pptx')

    const themeSpec = createFixtureThemeSpec(temporaryRoot('theme'))
    const created = givenStepSync('--no-cache の検証用デッキを作った', () =>
      runPecotv('no-cache/create', ['slide', 'create', projectDirectory, '--theme', themeSpec]))
    givenStepSync('2 枚目の見出しが --no-cache 用になっている', () => {
      writeFileSync(slidesPath, deckMarkdown('# --no-cache 2 枚目'))
    })

    const warm = givenStepSync('初回変換でキャッシュを作った', () =>
      runPecotv('no-cache/warm', ['slide', 'convert', projectDirectory, '--out', warmOut, '--json']))

    // 直前の run でキャッシュは埋まっている。--no-cache はそれを読まずに全ステップ変換する。
    // enabled: false と invalidated: none の組で「無効化の検知」ではなく「読まなかった」を表す。
    const noCache = whenStepSync('--no-cache を付けて変換する', () =>
      runPecotv(
        'no-cache/run',
        ['slide', 'convert', projectDirectory, '--out', noCacheOut, '--no-cache', '--json'],
      ))
    await attachFile('--no-cache で変換した PPTX', noCacheOut)
    thenStepSync('検証用デッキの作成が成功し、初回変換が全 miss になる', () => {
      expect(created.status).toBe(0)
      expect(warm.status).toBe(0)
      expect(lastEvent(warm.stdout, 'slide.convert.done')?.cache).toMatchObject({ enabled: true, hits: 0, misses: SLIDE_COUNT })
    })
    thenStepSync('--no-cache の変換が全 miss で、出力が書かれている', () => {
      expect(noCache.status).toBe(0)
      const noCacheDone = lastEvent(noCache.stdout, 'slide.convert.done')
      expect(noCacheDone?.cache).toMatchObject({
        enabled: false,
        hits: 0,
        misses: SLIDE_COUNT,
        invalidated: 'none',
      })
      expect(missKeysOf(noCacheDone)).toStrictEqual(
        Array.from({ length: SLIDE_COUNT }, (_value, index) => String(index + 1)),
      )
      // 方式 assert（#1147）: --no-cache の全変換も、env が決める方式で変換している。
      expectConvertRouteFromEnvironment(noCacheDone)
      expect(existsSync(noCacheOut)).toBe(true)
    })

    thenStepSync('--no-cache の run の合計時間が上限以内に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[cache-identity/no-cache] --no-cache 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(NO_CACHE_DURATION_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(NO_CACHE_DURATION_CEILING_MS)
    })
  }, 660_000)

  it('`--no-cache` で変換した直後に指定なしで変換すると、全ステップがキャッシュに一致する', async () => {
    await explains('`--no-cache` を指定したスライド変換の後のテストです。`--no-cache` の変換に続けて、指定なしで変換した場合は、全スライドがキャッシュと一致し、変換し直すステップが 0 件になることを確認します。')
    const itT0 = performance.now()
    const projectDirectory = temporaryRoot('no-cache-deck-after')
    const slidesPath = path.join(projectDirectory, 'slides.md')
    const warmOut = temporaryRoot('no-cache-warm-after.pptx')
    const noCacheOut = temporaryRoot('no-cache-run-after.pptx')
    const afterOut = temporaryRoot('no-cache-after.pptx')

    const themeSpec = createFixtureThemeSpec(temporaryRoot('theme-after'))
    const created = givenStepSync('--no-cache の検証用デッキを作った', () =>
      runPecotv('no-cache/create', ['slide', 'create', projectDirectory, '--theme', themeSpec]))
    givenStepSync('2 枚目の見出しが --no-cache 用になっている', () => {
      writeFileSync(slidesPath, deckMarkdown('# --no-cache 2 枚目'))
    })
    const warm = givenStepSync('初回変換でキャッシュを作った', () =>
      runPecotv('no-cache/warm', ['slide', 'convert', projectDirectory, '--out', warmOut, '--json']))
    // 保存・prune・manifest 更新は通常どおり動くため、続く通常 run は全ヒットになる。
    const noCache = givenStepSync('--no-cache を付けて変換した', () =>
      runPecotv(
        'no-cache/run',
        ['slide', 'convert', projectDirectory, '--out', noCacheOut, '--no-cache', '--json'],
      ))

    const after = whenStepSync('指定なしで続けて変換する', () =>
      runPecotv('no-cache/after', ['slide', 'convert', projectDirectory, '--out', afterOut, '--json']))
    thenStepSync('先に行った変換がすべて成功している', () => {
      expect(created.status).toBe(0)
      expect(warm.status).toBe(0)
      expect(noCache.status).toBe(0)
    })
    thenStepSync('続けた変換が全ヒットになる', () => {
      expect(after.status).toBe(0)
      const afterDone = lastEvent(after.stdout, 'slide.convert.done')
      expect(afterDone?.cache).toMatchObject({
        enabled: true,
        hits: SLIDE_COUNT,
        misses: 0,
        invalidated: 'none',
      })
      expect(missKeysOf(afterDone)).toStrictEqual([])
    })

    thenStepSync('3 回の変換の合計時間が上限以内に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[cache-identity/no-cache] 続けた変換 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(NO_CACHE_DURATION_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(NO_CACHE_DURATION_CEILING_MS)
    })
  }, 660_000)
})
