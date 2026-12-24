// slide create が作る雛形の確認（`pnpm test:e2e` のみ）。
// 作成したデッキの変換は features/slide_convert.feature で確認する。timeout 階層と duration ceiling は #506 / #1097。

/* eslint-disable security/detect-non-literal-fs-filename */
import { existsSync, rmSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  assertCliBuilt,
  createPecotvRunner,
  createFixtureThemeSpec,
} from '../_helpers/pecotv-e2e-run.js'
import { readOutput } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// runner は本体ツリーの cli/dist を直接実行する。上限 45s は、bootstrap 込みの計測（最悪 9.2s）にマージン 4.4 倍を取った値。
// 性能目標ではなく、hang regression を SIGTERM kill (600s) より手前で落とすための上限。
const DURATION_CEILING_MS = durationCeilingMs(45_000)

const temporaryRoot = useTemporaryDirectory('pecotv-e2e-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'golden-path/create-convert',
  isUnexpectedExit: status => status !== 0,
})

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

describe('CUJ 1: 黄金パス (slide create)', () => {
  it('クイックスタートの `slide create` が成功し、雛形の中間ファイルを作る', async () => {
    await explains('スライドの作成のテストです。`slide create` を実行した場合に、終了コード 0 で、雛形のページ・画像の置き場・`slides.md` の参照が作られ、不要な lint 設定が含まれないことを確認します。')
    const itT0 = performance.now()
    const projectDirectory = temporaryRoot('sample-cuj1')
    const themeSpec = givenStepSync('build できる fixture テーマがある', () => createFixtureThemeSpec(temporaryRoot('theme-cuj1')))
    // build できる fixture テーマを git+file:// で取得する。
    const create = whenStepSync('slide create でデッキを作る', () =>
      runPecotv('create', ['slide', 'create', projectDirectory, '--theme', themeSpec, '--json']))
    thenStepSync('終了コード 0 で、雛形のページと画像の置き場が作られる', () => {
      expect(create.status).toBe(0)
      expect(existsSync(path.join(projectDirectory, 'pages', 'cover.md'))).toBe(true)
      expect(existsSync(path.join(projectDirectory, 'pages', 'section.md'))).toBe(true)
      expect(existsSync(path.join(projectDirectory, 'pages', 'end.md'))).toBe(true)
      expect(existsSync(path.join(projectDirectory, 'public', 'slides', 'images'))).toBe(true)
      expect(existsSync(path.join(projectDirectory, 'public', 'slides', 'diagrams'))).toBe(true)
      expect(existsSync(path.join(projectDirectory, 'public', 'slides', 'html'))).toBe(true)
    })
    thenStepSync('package.json に eslint と prettier の設定を含まず、slides.md が cover.md を参照する', () => {
      const packageJsonText = readOutput(path.join(projectDirectory, 'package.json'))
      expect(packageJsonText).not.toMatch(/"eslint[-/]/)
      expect(packageJsonText).not.toMatch(/"prettier[-/]/)

      const slidesMdText = readOutput(path.join(projectDirectory, 'slides.md'))
      expect(slidesMdText).toContain('src: ./pages/cover.md')
    })
    thenStepSync('作成にかかった時間が上限に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(DURATION_CEILING_MS)
    })
  }, 660_000)
})
