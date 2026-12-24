// #931 CUJ-B: 保存先が作れない run（all:manifest）が実 CLI の `--json` payload から観測できることの検証。
// `pptx/cache` を通常ファイルに置換して mkdir を EEXIST で throw させる（権限に依存しない）。置換の前に親の `pptx/` を作る。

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
  SAVE_FAILED_PREFIX,
  SLIDE_COUNT,
  UPDATE_FAILED_PREFIX,
  cacheDirectoryOf,
  deckMarkdown,
} from '../_helpers/cache-warning.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 7.4s にマージン 4.4 倍を取り 35s へ切り上げ（vitest.e2e.config.ts の maxWorkers 構成）。
const SINGLE_CONVERT_CEILING_MS = durationCeilingMs(35_000)

const temporaryRoot = useTemporaryDirectory('pecotv-cache-warning-b-', { hook: 'all' })
const projectDirectory = (): string => temporaryRoot('cache-warning-deck')

const runPecotv = createPecotvRunner({
  logPrefix: 'cache-warning/save',
  // 本ファイルの CUJ は exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

// Chromium cache 不在環境では skip する（cache-identity 系と同じ方針）。
const isChromiumReady = await isBrowserReady()

describe.skipIf(!isChromiumReady)('CUJ: キャッシュ系警告が --json payload から観測できる', () => {
  it('キャッシュの保存先が作れない場合、保存と更新の失敗を done の結果に含め、`all:manifest` にする', async () => {
    await explains('キャッシュの警告の出力のテストです。キャッシュの保存先を作れない場合に、終了コード 0 のまま、保存と更新の失敗の警告を done の結果へ含め、`invalidated` は `all:manifest` になることを確認します。')
    const itT0 = performance.now()
    const saveFailOut = temporaryRoot('warning-save-fail.pptx')

    // 追跡下の fixture を書き換えないよう mkdtemp 配下へ `slide create` する。
    const themeSpec = createFixtureThemeSpec(temporaryRoot('theme'))
    const created = givenStepSync('保存失敗の検証用デッキを作った', () =>
      runPecotv('create', ['slide', 'create', projectDirectory(), '--theme', themeSpec]))
    givenStepSync('3 枚のデッキの本文が置かれている', () => {
      writeFileSync(path.join(projectDirectory(), 'slides.md'), deckMarkdown())
    })

    const cacheDirectory = cacheDirectoryOf(projectDirectory())
    givenStepSync('キャッシュの保存先がファイルで塞がれている', () => {
      mkdirSync(path.dirname(cacheDirectory), { recursive: true })
      writeFileSync(cacheDirectory, 'not-a-directory')
    })

    const saveFail = whenStepSync('保存先が塞がれたまま変換する', () =>
      runPecotv('save-fail', ['slide', 'convert', projectDirectory(), '--out', saveFailOut, '--json']))
    await attachFile('保存に失敗した run の PPTX', saveFailOut)
    thenStepSync('検証用デッキの作成が成功している', () => {
      expect(created.status).toBe(0)
    })
    thenStepSync('変換が成功し、出力が書かれている', () => {
      expect(saveFail.status).toBe(0)
      expect(existsSync(saveFailOut)).toBe(true)
    })

    thenStepSync('done の結果に、保存と更新の失敗の警告があり、invalidated が all:manifest になる', () => {
      const done = lastEvent(saveFail.stdout, 'slide.convert.done')
      expect(done).toBeDefined()
      expect(warningsStartingWith(done?.warnings, MANIFEST_INVALID_PREFIX)).toHaveLength(1)
      // 保存はステップごとに失敗するため枚数分、manifest 更新は終端 1 回だけ
      expect(warningsStartingWith(done?.warnings, SAVE_FAILED_PREFIX)).toHaveLength(SLIDE_COUNT)
      expect(warningsStartingWith(done?.warnings, UPDATE_FAILED_PREFIX)).toHaveLength(1)
      // 掃除は readdir 失敗で無害に抜けるため、分岐 3（all:error）へは入らない
      expect(warningsStartingWith(done?.warnings, CACHE_UNUSABLE_PREFIX)).toStrictEqual([])
      expect(done?.cache).toMatchObject({ invalidated: 'all:manifest' })
      // 変換エラーは無い。フィールド不在（旧版）と区別するため空配列であることまで見る (#949)
      expect(done?.errors).toStrictEqual([])
    })

    thenStepSync('変換 1 回の時間が上限以内になる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[cache-warning/save] CUJ-B 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(SINGLE_CONVERT_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(SINGLE_CONVERT_CEILING_MS)
    })
  }, 660_000)
})
