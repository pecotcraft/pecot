// 黄金パス（slide create → convert）と中間ファイルの確認（`pnpm test:e2e` のみ。実 slidev build / Chromium）。
// ほかの黄金パスの CUJ は別ファイルで並列に動く。timeout 階層と duration ceiling は #506 / #1097。

/* eslint-disable security/detect-non-literal-fs-filename */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  assertCliBuilt,
  createPecotvRunner,
  isChromiumCached,
  lastEvent,
  createFixtureThemeSpec,
} from '../_helpers/pecotv-e2e-run.js'
import { YauzlYazlPptxArchive } from '../../src/infra/pptx-ooxml/archive.js'
import { attachFile, readOutput } from '../_helpers/attach.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, step, thenStep, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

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
  // cold 環境の Chromium install は本ファイルだけが担う。install 失敗時に hang させないため、完了後も chromiumReady は解除しない。
  if (!isChromiumCached()) {
    spawnSync('npx', ['playwright', 'install', 'chromium'], {
      stdio: 'inherit',
      timeout: 300_000,
    })
  }
}, 360_000)

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

const isChromiumReady = isChromiumCached()

describe.skipIf(!isChromiumReady)('CUJ 1: 黄金パス (slide create → convert)', () => {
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

  it('`slide create` で作ったデッキを `slide convert` すると成功し、PPTX の画像のメディアに連番を付けた名前へ変える', async () => {
    await explains('スライドの変換のテストです。`slide create` で作ったデッキへ画像のページを 2 件足し、`slide convert` した場合に、終了コード 0 で `done` が出力されることを確認します。PPTX の画像のメディアが連番つきの名前になることも確認します。')
    const itT0 = performance.now()
    const { projectDirectory, pptxOut, create } = givenStepSync('画像のページを 2 件足した、`slide create` 済みのデッキがある', () => {
      const projectDirectory = temporaryRoot('sample-cuj1-convert')
      const pptxOut = temporaryRoot('cuj1.pptx')
      const create = runPecotv('create', ['slide', 'create', projectDirectory, '--theme', createFixtureThemeSpec(temporaryRoot('theme-cuj1-convert')), '--json'])
      // 画像メディアを伴うページを 2 件追加する（section は画像 1 枚を描く）。
      const slidesMdPath = path.join(projectDirectory, 'slides.md')
      for (const name of ['media-a', 'media-b']) {
        writeFileSync(
          path.join(projectDirectory, 'pages', `${name}.md`),
          `---\nlayout: section\nheading: 画像のページ ${name}\ndescription: 画像を 1 枚持つ\n---\n`,
        )
      }
      writeFileSync(
        slidesMdPath,
        readFileSync(slidesMdPath, 'utf8')
        + '\n---\nsrc: ./pages/media-a.md\n---\n'
        + '\n---\nsrc: ./pages/media-b.md\n---\n',
      )
      return { projectDirectory, pptxOut, create }
    })
    const convert = await whenStep('slide convert で変換する', async () => {
      const convert = runPecotv('convert', ['slide', 'convert', projectDirectory, '--out', pptxOut, '--json'])
      await attachFile('変換した PPTX', pptxOut)
      return convert
    })
    thenStepSync('create と convert が成功し、done の event が出力される', () => {
      expect(create.status).toBe(0)
      expect(convert.status).toBe(0)
      expect(existsSync(pptxOut)).toBe(true)
      // SIGTERM kill 区別: stdout に slide.convert.done event が出力されていること
      expect(lastEvent(convert.stdout, 'slide.convert.done')).toBeDefined()
    })
    await thenStep('画像メディアが <stem>-s<N>.<ext> に改名され、slide rels の Target が改名後を指す', async () => {
      const archive = new YauzlYazlPptxArchive()
      const reader = await step('変換した PPTX を開く', () => archive.read(pptxOut))
      try {
        const parts = await step('PPTX のパーツを読む', async () => {
          const read: { name: string, buffer: Buffer }[] = []
          for await (const entry of reader.entries()) {
            read.push({ name: entry.part, buffer: await entry.read() })
          }
          return read
        })
        const mediaEntries = parts
          .map(p => p.name)
          .filter(n => n.startsWith('ppt/media/') && n !== 'ppt/media/')
        const renamed = mediaEntries.filter(n => /\/[^/]+-s\d+\.[a-z0-9]+$/i.test(n))
        // (a) <stem>-s<N>.<ext> 形式が 2 件以上
        expect(renamed.length).toBeGreaterThanOrEqual(2)
        // (b) ppt/media/ 配下の全エントリが rename 済 (生 filename ゼロ)
        expect(renamed.length).toBe(mediaEntries.length)
        // (c) slide rels の Target が rename 後を指す
        const slideRels = parts.filter(p => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(p.name))
        const allRelsXml = slideRels.map(p => p.buffer.toString('utf8')).join('\n')
        expect(allRelsXml).toMatch(/Target="\.\.\/media\/[^"]+-s\d+\.[a-z0-9]+"/i)
      }
      finally {
        await reader.close()
      }
    })
    thenStepSync('create から convert までの時間が上限に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(DURATION_CEILING_MS)
    })
  }, 660_000)
})
