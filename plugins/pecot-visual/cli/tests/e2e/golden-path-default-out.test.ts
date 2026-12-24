// 黄金パスのうち `--out` 省略時。既定の出力パスが slides.md の title 由来で決まることを、実変換で見る。
// Chromium cache 不在時は describe ごと skip する（install は golden-path-create-convert が担う）。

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
  createFixtureThemeSpec,
} from '../_helpers/pecotv-e2e-run.js'
import { attachFile } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

// hang regression を spawnSync の SIGTERM kill（600s）より手前で落とす上限。性能目標ではない。
// 並列計測の本 CUJ 最悪 8.9s にマージン 4.4 倍を取り 40s へ切り上げ。
const DURATION_CEILING_MS = durationCeilingMs(40_000)

const temporaryRoot = useTemporaryDirectory('pecotv-e2e-default-out-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'golden-path/default-out',
  isUnexpectedExit: status => status !== 0,
})

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

const isChromiumReady = await isBrowserReady()

describe.skipIf(!isChromiumReady)('CUJ 1b: --out 省略時', () => {
  it('`--out` を省略すると、`slides.md` の `title` から決めた既定のパスへ PPTX を書き出す', async () => {
    await explains('`slide convert` の出力先の既定値のテストです。`--out` を省略した場合に、`slides.md` の `title` から決めた `pptx/` 配下のパスへ書き出し、プロジェクト名由来の旧い名前では書き出さないことを確認します。')
    const itT0 = performance.now()
    // slide create は title を basename で上書きするため、title 由来と basename 由来の既定名が一致してしまう。
    // 区別して検証するため、title を basename と異なる値へ書き換えてから変換する。
    const expectedTitle = 'E2E タイトル 2026'
    const { projectDirectory, created } = givenStepSync('title を書き換えた、`slide create` 済みのデッキがある', () => {
      const projectDirectory = temporaryRoot('sample-cuj1b')
      const themeSpec = createFixtureThemeSpec(temporaryRoot('theme-cuj1b'))
      const created = runPecotv('create', ['slide', 'create', projectDirectory, '--theme', themeSpec])
      const slidesMdPath = path.join(projectDirectory, 'slides.md')
      writeFileSync(
        slidesMdPath,
        readFileSync(slidesMdPath, 'utf8').replace(/^title:.*$/m, () => `title: ${expectedTitle}`),
      )
      return { projectDirectory, created }
    })
    const expectedOut = path.join(projectDirectory, 'pptx', `${expectedTitle}.pptx`)
    const convert = await whenStep('--out を省略して変換する', async () => {
      const convert = runPecotv('convert', ['slide', 'convert', projectDirectory, '--json'])
      await attachFile('既定のパスに出た PPTX', expectedOut)
      return convert
    })
    thenStepSync('create と convert が終了コード 0 で成功する', () => {
      expect(created.status).toBe(0)
      expect(convert.status).toBe(0)
    })
    thenStepSync('title 由来のパスに PPTX が出て、done の output も同じパスを指し、basename 由来の旧パスには出ない', () => {
      expect(existsSync(expectedOut)).toBe(true)
      // done イベントの output も title 由来パスを指す
      expect(lastEvent(convert.stdout, 'slide.convert.done')?.output).toBe(expectedOut)
      // basename 由来の旧既定パスは生成されない
      const legacyOut = path.join(projectDirectory, 'pptx', `${path.basename(projectDirectory)}.pptx`)
      expect(existsSync(legacyOut)).toBe(false)
    })
    thenStepSync('変換の所要時間が上限に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(DURATION_CEILING_MS)
    })
  }, 660_000)
})
