// #931 CUJ-C: 変換後に失敗した run でも、キャッシュ系警告が error payload に載ることの検証（#945）。
// `pptx/cache` を通常ファイルに置換して保存・更新を throw させ、`--out` に既存ディレクトリを渡して書き出しを EISDIR で失敗させる。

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
  MANIFEST_INVALID_PREFIX,
  SAVE_FAILED_PREFIX,
  SLIDE_COUNT,
  UPDATE_FAILED_PREFIX,
  cacheDirectoryOf,
  deckMarkdown,
} from '../_helpers/cache-warning.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 7.5s にマージン 4.4 倍を取り 35s へ切り上げ（vitest.e2e.config.ts の maxWorkers 構成）。
const SINGLE_CONVERT_CEILING_MS = durationCeilingMs(35_000)

const temporaryRoot = useTemporaryDirectory('pecotv-cache-warning-c-', { hook: 'all' })
const projectDirectory = (): string => temporaryRoot('cache-warning-deck')

const runPecotv = createPecotvRunner({
  logPrefix: 'cache-warning/merge',
  // 本ファイルは exit 1 を期待する CUJ を含むため、tail は spawnSync timeout のときだけ出す。
  isUnexpectedExit: status => status === null,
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
  it('変換の後で失敗した場合も、error の結果に同じキャッシュの警告を含める', async () => {
    await explains('キャッシュの警告の出力のテストです。キャッシュの保存先が作れず、出力先もディレクトリで失敗する場合に、終了コード 1 の `slide.convert.error` に、保存と更新の失敗の警告が含まれることを確認します。')
    const itT0 = performance.now()

    const themeSpec = createFixtureThemeSpec(temporaryRoot('theme'))
    const created = givenStepSync('出力失敗の検証用デッキを作った', () =>
      runPecotv('create', ['slide', 'create', projectDirectory(), '--theme', themeSpec]))
    givenStepSync('3 枚のデッキの本文が置かれている', () => {
      writeFileSync(path.join(projectDirectory(), 'slides.md'), deckMarkdown())
    })

    const cacheDirectory = cacheDirectoryOf(projectDirectory())
    givenStepSync('キャッシュの保存先がファイルで塞がれている', () => {
      mkdirSync(path.dirname(cacheDirectory), { recursive: true })
      writeFileSync(cacheDirectory, 'not-a-directory')
    })

    // --out に既存ディレクトリを指定すると、pipeline 完走後の書き出しが EISDIR で失敗する。
    const outAsDirectory = temporaryRoot('warning-out-dir')
    givenStepSync('出力先に既存のディレクトリがある', () => {
      mkdirSync(outAsDirectory, { recursive: true })
    })

    const failed = whenStepSync('出力先がディレクトリのまま変換する', () =>
      runPecotv('merge-fail', ['slide', 'convert', projectDirectory(), '--out', outAsDirectory, '--json']))
    thenStepSync('検証用デッキの作成が成功し、保存先がファイルのまま残る', () => {
      expect(created.status).toBe(0)
      expect(existsSync(cacheDirectory)).toBe(true)
    })
    thenStepSync('変換が失敗する', () => {
      expect(failed.status).toBe(1)
    })

    thenStepSync('error の結果の種別が merge-failed で、キャッシュの警告を含む', () => {
      const error = lastEvent(failed.stdout, 'slide.convert.error')
      expect(error).toBeDefined()
      // pipeline 到達後の生 Error は merge-failed へ wrap される（unknown にならない）
      expect(error?.kind).toBe('merge-failed')
      expect(warningsStartingWith(error?.warnings, MANIFEST_INVALID_PREFIX)).toHaveLength(1)
      expect(warningsStartingWith(error?.warnings, SAVE_FAILED_PREFIX)).toHaveLength(SLIDE_COUNT)
      expect(warningsStartingWith(error?.warnings, UPDATE_FAILED_PREFIX)).toHaveLength(1)
      // pipeline は完走しており変換エラーは無い。フィールド不在（旧版）と区別するため
      // 空配列であることまで見る (#945)
      expect(error?.errors).toStrictEqual([])
    })

    thenStepSync('変換 1 回の時間が上限以内に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[cache-warning/merge] CUJ-C 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(SINGLE_CONVERT_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(SINGLE_CONVERT_CEILING_MS)
    })
  }, 660_000)
})
