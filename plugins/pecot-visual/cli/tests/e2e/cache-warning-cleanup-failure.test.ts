// #931 CUJ-A: 掃除が throw する manifest 破損（分岐 3 = all:error）が実 CLI の `--json` payload から観測できることの検証。
// 警告は fs の状態だけで注入する（権限に依存させない）。`cache/slide-<N>.pptx` を同名ディレクトリに置換し、`rm` を EISDIR で throw させる。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { isBrowserReady } from '../_helpers/browser-ready.js'
import {
  assertCliBuilt,
  createPecotvRunner,
  lastEvent,
  warningsStartingWith,
  createFixtureThemeSpec,
} from '../_helpers/pecotv-e2e-run.js'
import {
  CACHE_UNUSABLE_PREFIX,
  MANIFEST_INVALID_PREFIX,
  SLIDE_COUNT,
  cacheDirectoryOf,
  deckMarkdown,
} from '../_helpers/cache-warning.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 13.8s にマージン 4.4 倍を取り 62s へ切り上げ（vitest.e2e.config.ts の maxWorkers 構成）。
const TWO_CONVERT_CEILING_MS = durationCeilingMs(62_000)

const temporaryRoot = useTemporaryDirectory('pecotv-cache-warning-a-', { hook: 'all' })
const projectDirectory = (): string => temporaryRoot('cache-warning-deck')

const runPecotv = createPecotvRunner({
  logPrefix: 'cache-warning/cleanup',
  // 本ファイルの CUJ は exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

// Chromium cache 不在環境では skip する（cache-identity 系と同じ方針。cold ダウンロードの
// 所要時間が読めず、本テストは 2 回の変換で既に重い）。
const isChromiumReady = await isBrowserReady()

describe.skipIf(!isChromiumReady)('CUJ: キャッシュ系警告が --json payload から観測できる', () => {
  it('キャッシュの掃除に失敗する manifest の破損があっても、done の結果に警告 2 件と `all:error` を含める', async () => {
    await explains('キャッシュの警告の出力のテストです。manifest が不正で、掃除が失敗する場合に、終了コード 0 のまま、done の結果へ警告 2 件と `all:error` を含めることを確認します。')
    const itT0 = performance.now()
    const warmOut = temporaryRoot('warning-warm.pptx')
    const brokenOut = temporaryRoot('warning-broken.pptx')
    const convertArguments = (out: string): readonly string[] =>
      ['slide', 'convert', projectDirectory(), '--out', out, '--json']

    // 追跡下の fixture を書き換えないよう mkdtemp 配下へ `slide create` する。
    // create が plugin-root の node_modules への symlink を張るので tmp でも build が通る。
    const themeSpec = createFixtureThemeSpec(temporaryRoot('theme'))
    const created = givenStepSync('掃除失敗の検証用デッキを作った', () =>
      runPecotv('create', ['slide', 'create', projectDirectory(), '--theme', themeSpec]))
    givenStepSync('3 枚のデッキの本文が置かれている', () => {
      writeFileSync(path.join(projectDirectory(), 'slides.md'), deckMarkdown())
    })

    // 1. キャッシュ生成。ここで cache/manifest.json と cache/slide-<N>.pptx が揃う。
    const warm = givenStepSync('初回変換でキャッシュを作った', () => runPecotv('warm', convertArguments(warmOut)))

    // manifest を破損させ、掃除対象 1 件をディレクトリへ置換する（rm が EISDIR で throw し、pipeline の外側 catch の分岐 3 へ抜ける）。
    const cacheDirectory = cacheDirectoryOf(projectDirectory())
    const artifactPath = path.join(cacheDirectory, 'slide-100.pptx')
    const wasArtifactPresent = givenStepSync('manifest が壊れ、掃除対象の成果物がディレクトリに置き換わっている', () => {
      writeFileSync(path.join(cacheDirectory, 'manifest.json'), '{')
      const wasPresent = existsSync(artifactPath)
      rmSync(artifactPath, { force: true })
      mkdirSync(artifactPath, { recursive: true })
      return wasPresent
    })

    const broken = whenStepSync('キャッシュを壊した後で変換する', () => runPecotv('broken-cleanup', convertArguments(brokenOut)))
    await attachFile('キャッシュを壊した後の PPTX', brokenOut)
    thenStepSync('検証用デッキの作成が成功し、初回変換が全 miss で、掃除対象の成果物があった', () => {
      expect(created.status).toBe(0)
      expect(warm.status).toBe(0)
      expect(lastEvent(warm.stdout, 'slide.convert.done')?.cache).toMatchObject({
        enabled: true,
        hits: 0,
        misses: SLIDE_COUNT,
      })
      expect(wasArtifactPresent).toBe(true)
    })
    thenStepSync('変換が成功し、出力が書かれている', () => {
      // キャッシュ由来の失敗で変換自体は落とさない
      expect(broken.status).toBe(0)
      expect(existsSync(brokenOut)).toBe(true)
    })

    thenStepSync('done の結果に警告 2 件があり、invalidated が all:error になる', () => {
      const done = lastEvent(broken.stdout, 'slide.convert.done')
      expect(done).toBeDefined()
      // 掃除より前に積んだ manifest 警告と、退避の理由である外側 catch の警告が両方残る
      expect(warningsStartingWith(done?.warnings, MANIFEST_INVALID_PREFIX)).toHaveLength(1)
      expect(warningsStartingWith(done?.warnings, CACHE_UNUSABLE_PREFIX)).toHaveLength(1)
      // enabled: false は --no-cache と同じ表示になるため、退避の理由は invalidated で区別する
      expect(done?.cache).toMatchObject({ enabled: false, invalidated: 'all:error' })
      // 変換エラーは無い。フィールド不在（旧版）と区別するため空配列であることまで見る (#949)
      expect(done?.errors).toStrictEqual([])
    })

    thenStepSync('2 回の変換の合計時間が上限以内に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[cache-warning/cleanup] CUJ-A 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(TWO_CONVERT_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(TWO_CONVERT_CEILING_MS)
    })
  }, 660_000)
})
