// #949: level=element の変換エラーが、成功完走した run の `slide.convert.done` payload から観測できることの検証。`.point-number` を `display: none` で 2 枚目に置いて element エラーを 1 件作る（1 枚目だけ不発になる位置依存は原因未特定）。
// 2 回目の convert は 1 回目（`--no-cache`）へのキャッシュヒットが前提で、`errors: []` と診断を再実行しない旨の警告が出る（run をまたぐので分割しない）。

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
  createFixtureThemeSpec,
  FIXTURE_THEME_NAME,
} from '../_helpers/pecotv-e2e-run.js'
import { readZipEntries } from '../_helpers/zip-entries.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStep, thenStepSync, whenStep } from '../_helpers/step.js'

const PRERENDER_SELECTOR = '.point-number'
const SLIDE_COUNT = 2

/**
pipeline がキャッシュヒット時に積む警告。途中にヒット数が入るため、前後で判定する。
*/
const CACHE_REUSE_PREFIX = 'element diagnostics were not re-run for'
const CACHE_REUSE_SUFFIX = 'steps because their cache was reused'

function cacheReuseWarnings(warnings: readonly string[] | undefined): readonly string[] {
  return (warnings ?? []).filter(warning => warning.startsWith(CACHE_REUSE_PREFIX) && warning.endsWith(CACHE_REUSE_SUFFIX))
}

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 12.2s にマージン 4.4 倍を取り 55s へ切り上げ。
const ELEMENT_ERROR_CEILING_MS = durationCeilingMs(55_000)

const temporaryRoot = useTemporaryDirectory('pecotv-element-error-', { hook: 'all' })
const projectDirectory = (): string => temporaryRoot('element-error-deck')
const cachedProjectDirectory = (): string => temporaryRoot('element-error-cached-deck')

const runPecotv = createPecotvRunner({
  logPrefix: 'element-error',
  // 本ファイルの CUJ はすべて exit 0 を期待するため、0 以外はすべて一次情報を残す。
  isUnexpectedExit: status => status !== 0,
})

/**
pptx 内のスライドパーツ数。デッキ全体が変換されたことを出力側から確かめる。
*/
async function slidePartCount(pptxPath: string): Promise<number> {
  const entries = await readZipEntries(pptxPath)
  return entries.keys().filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name)).toArray().length
}

function deckMarkdown(): string {
  return [
    '---',
    `theme: "${FIXTURE_THEME_NAME}"`,
    'title: Element Error Observability E2E',
    'canvasWidth: 960',
    'aspectRatio: \'16/9\'',
    '---',
    '',
    '# 制御群: 可視の point-number',
    '',
    `<div class="${PRERENDER_SELECTOR.slice(1)}">1</div>`,
    '',
    '先頭スライドの本文。',
    '',
    '---',
    '',
    '# 実験群: display:none の point-number',
    '',
    `<div class="${PRERENDER_SELECTOR.slice(1)}" style="display: none">2</div>`,
    '',
    '末尾スライドの本文。',
    '',
  ].join('\n')
}

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

// Chromium cache 不在環境では skip する（cache-identity 系と同じ方針）。
const isChromiumReady = await isBrowserReady()

describe.skipIf(!isChromiumReady)('CUJ: element エラーが成功 run の done payload から観測できる', () => {
  it('不可視の要素を含むスライドを変換しても終了コード 0 で、done の結果に element の失敗を 1 件含める', async () => {
    await explains('要素単位の失敗の出力のテストです。表示されない要素を含むスライドを変換した場合に、終了コード 0 のまま `errors` へ `level: element` を 1 件含めることを確認します。')
    const itT0 = performance.now()
    const { outPath, created } = givenStepSync('表示される要素と表示されない要素のスライドを置いたデッキがある', () => {
      const outPath = temporaryRoot('element-error.pptx')
      // 追跡下の fixture を書き換えないよう mkdtemp 配下へ `slide create` する。
      // create が plugin-root の node_modules への symlink を張るので tmp でも build が通る。
      const themeSpec = createFixtureThemeSpec(temporaryRoot('theme'))
      const created = runPecotv('create', ['slide', 'create', projectDirectory(), '--theme', themeSpec])
      writeFileSync(path.join(projectDirectory(), 'slides.md'), deckMarkdown())
      return { outPath, created }
    })
    const converted = await whenStep('キャッシュを使わずに変換する', async () => {
      const converted = runPecotv('convert', [
        'slide', 'convert', projectDirectory(), '--out', outPath, '--json', '--no-cache',
      ])
      await attachFile('1 回目の run の PPTX', outPath)
      return converted
    })
    await thenStep('デッキの作成と変換が成功し、全スライドが出力される', async () => {
      expect(created.status).toBe(0)
      // element エラーは run の成否を落とさない。pptx も全枚数ぶん生成される。
      expect(converted.status).toBe(0)
      expect(existsSync(outPath)).toBe(true)
      expect(await slidePartCount(outPath)).toBe(SLIDE_COUNT)
    })
    thenStepSync('done の errors に、表示されない要素の失敗が理由つきで 1 件載る', () => {
      const done = lastEvent(converted.stdout, 'slide.convert.done')
      expect(done).toBeDefined()
      // フィールド不在（旧版）と区別するため、配列として取り出せることまで見る
      expect(done?.errors).toBeInstanceOf(Array)
      // スライド番号はデッキ構成の変更で動くため、level と selector で絞る
      const elementErrors = (done?.errors ?? []).filter(
        entry => entry.level === 'element' && entry.selector === PRERENDER_SELECTOR,
      )
      expect(elementErrors).toHaveLength(1)
      // display:none の要素では boundingBox() が throw せず null を返し、hiRes 側の null 判定が「要素が不可視」として失敗を積む。
      // 接頭辞だけでは screenshot() の 30 秒 timeout へ戻った場合と区別できないので、理由まで実 CLI で固定する。
      expect(elementErrors[0]?.message).toBe('hiRes screenshot failed: element is not visible (boundingBox is null)')
      // 値は構成依存なので型だけ見る（不在のまま JSON 化されていないことの確認）
      expect(typeof elementErrors[0]?.slideNumber).toBe('number')
      // Playwright の call log は message に載せない（機械可読 payload としての可読性）
      expect(elementErrors[0]?.message).not.toContain('Call log:')
      // 今回の errors は計測した値（キャッシュ再利用で診断を飛ばした run ではない）
      expect(cacheReuseWarnings(done?.warnings)).toStrictEqual([])
    })
    thenStepSync('変換にかかった時間が上限に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[element-error] CUJ 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(ELEMENT_ERROR_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(ELEMENT_ERROR_CEILING_MS)
    })
  }, 660_000)

  it('不可視の要素を含むスライドを変換した結果をキャッシュから使う場合は、done の errors を空にし、診断を再実行していない警告を出す', async () => {
    await explains('要素単位の失敗の出力のテストです。表示されない要素を含むスライドを一度変換した後にキャッシュを使って変換した場合に、終了コード 0 のまま `errors` を空にし、診断を再実行していない警告を出すことを確認します。')
    const itT0 = performance.now()
    const cachedOutPath = givenStepSync('表示されない要素を含むスライドを 1 回変換したデッキがある', () => {
      const outPath = temporaryRoot('element-error-first.pptx')
      const themeSpec = createFixtureThemeSpec(temporaryRoot('theme-cached'))
      runPecotv('create', ['slide', 'create', cachedProjectDirectory(), '--theme', themeSpec])
      writeFileSync(path.join(cachedProjectDirectory(), 'slides.md'), deckMarkdown())
      runPecotv('convert', [
        'slide', 'convert', cachedProjectDirectory(), '--out', outPath, '--json', '--no-cache',
      ])
      return temporaryRoot('element-error-cached.pptx')
    })
    // 1 回目が残したキャッシュにヒットさせるため、`--no-cache` を外す。
    const cached = await whenStep('キャッシュを使って変換する', async () => {
      const cached = runPecotv('convert-cached', [
        'slide', 'convert', cachedProjectDirectory(), '--out', cachedOutPath, '--json',
      ])
      await attachFile('キャッシュヒット run の PPTX', cachedOutPath)
      return cached
    })
    await thenStep('変換が成功し、全スライドが出力される', async () => {
      expect(cached.status).toBe(0)
      expect(existsSync(cachedOutPath)).toBe(true)
      expect(await slidePartCount(cachedOutPath)).toBe(SLIDE_COUNT)
    })
    thenStepSync('全スライドがキャッシュに一致し、errors が空で、診断を再実行していない警告がヒット数つきで出る', () => {
      const cachedDone = lastEvent(cached.stdout, 'slide.convert.done')
      expect(cachedDone?.cache).toMatchObject({ enabled: true, hits: SLIDE_COUNT, misses: 0 })
      // 「errors: [] はデッキに要素エラーが無いことを意味しない」（convert.ts）を実 CLI で固定する。
      expect(cachedDone?.errors).toStrictEqual([])
      expect(cacheReuseWarnings(cachedDone?.warnings))
        .toStrictEqual([`${CACHE_REUSE_PREFIX} ${String(SLIDE_COUNT)} ${CACHE_REUSE_SUFFIX}`])
    })
    thenStepSync('2 回の変換の合計時間が上限に収まる', () => {
      const totalMs = performance.now() - itT0
      console.info(`[element-error] CUJ 合計 ${(totalMs / 1000).toFixed(1)}s (ceiling ${String(ELEMENT_ERROR_CEILING_MS / 1000)}s)`)
      expect(totalMs).toBeLessThan(ELEMENT_ERROR_CEILING_MS)
    })
  }, 660_000)
})
