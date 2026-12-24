// 失敗の結果を確かめる CUJ。slidev build と Chromium を起動しない軽いものを 1 ファイルに集める。

/* eslint-disable security/detect-non-literal-fs-filename */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { assertCliBuilt, createPecotvRunner } from '../_helpers/pecotv-e2e-run.js'
import { useTemporaryDirectory } from '../_helpers/temporary-directory.js'
import { copyFixtureTheme } from '../_helpers/theme-fixtures.js'
import { durationCeilingMs } from '../_helpers/duration-ceiling.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// 軽い CUJ を束ねるため、ファイル全体ではなく it 単位で ceiling を引く。最も重い it の最悪 1.83s にマージン 4.4 倍を取り 9s へ切り上げ。
// 性能目標ではなく、hang regression を SIGTERM kill (600s) より手前で落とすための上限。
const PER_IT_CEILING_MS = durationCeilingMs(9000)

const temporaryRoot = useTemporaryDirectory('pecotv-e2e-errors-', { hook: 'all' })

const runPecotv = createPecotvRunner({
  logPrefix: 'golden-path/errors',
  // 本ファイルは exit 1 を期待する CUJ を含むため、tail は spawnSync timeout のときだけ出す。
  isUnexpectedExit: status => status === null,
})

/**
最終行の structuredContent から失敗の kind を読む。エラーパスの payload はこの 1 行で完結する。
*/
function lastKind(stdout: string): string {
  // eslint-disable-next-line no-restricted-syntax -- JSON.parse narrowing
  return (JSON.parse(stdout.trim().split('\n').pop() ?? '{}') as { kind?: string }).kind ?? ''
}

beforeAll(() => {
  assertCliBuilt()
})

afterAll(() => {
  if (temporaryRoot() !== '') rmSync(temporaryRoot(), { recursive: true, force: true })
})

describe('CUJ 3: エラーパス', () => {
  it('既存のディレクトリへ `--force` なしで `slide create` すると、終了コード 1 で `dest-exists` を返す', async () => {
    await explains('`slide create` の既存のディレクトリの扱いのテストです。作成済みのディレクトリへ `--force` なしでもう一度作成した場合に、終了コードが 1 で、失敗の理由が `dest-exists` になることを確認します。')
    const itT0 = performance.now()
    // create だけを見る CUJ なので、依存を持たない写し（file:）で足りる。
    const { projectDirectory, theme, first } = givenStepSync('`slide create` 済みのデッキがある', () => {
      const projectDirectory = temporaryRoot('sample-cuj3-exist')
      const theme = copyFixtureTheme('with-declaration', temporaryRoot('theme-cuj3-exist')).spec
      const first = runPecotv('create', ['slide', 'create', projectDirectory, '--theme', theme])
      return { projectDirectory, theme, first }
    })
    const second = whenStepSync('同じディレクトリへ --force なしでもう一度作る', () =>
      runPecotv('create-again', ['slide', 'create', projectDirectory, '--theme', theme, '--json']))
    thenStepSync('1 回目は終了コード 0 で、2 回目は終了コード 1 で dest-exists になる', () => {
      expect(first.status).toBe(0)
      expect(second.status).toBe(1)
      expect(lastKind(second.stdout)).toBe('dest-exists')
    })
    thenStepSync('この CUJ の所要時間が上限以内に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(PER_IT_CEILING_MS)
    })
  }, 240_000)

  it('存在しないプロジェクトを `slide convert` に指定すると、終了コード 1 で `project-not-found` を返す', async () => {
    await explains('`slide convert` の入力の検証のテストです。存在しないディレクトリを指定した場合に、終了コードが 1 で、失敗の理由が `project-not-found` になることを確認します。')
    const itT0 = performance.now()
    const input = givenStepSync('runPecotv に渡す入力がある', () => ['convert-missing', [
      'slide', 'convert',
      temporaryRoot('nonexistent'),
      '--out', temporaryRoot('x.pptx'),
      '--json',
    ]] satisfies Parameters<typeof runPecotv>)
    const result = whenStepSync('存在しないプロジェクトを slide convert に渡す', () => runPecotv(...input))
    thenStepSync('終了コードは 1 で、最後のエラーの種別は project-not-found になる', () => {
      expect(result.status).toBe(1)
      expect(lastKind(result.stdout)).toBe('project-not-found')
    })
    thenStepSync('この CUJ の所要時間が上限以内に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(PER_IT_CEILING_MS)
    })
  }, 60_000)

  it('`--theme` に不正な値を指定すると、終了コード 1 で `invalid-theme` を返す', async () => {
    await explains('`slide convert` のテーマの指定の検証のテストです。`--theme` にシェルの構文を含む不正な値を指定した場合に、終了コードが 1 で、失敗の理由が `invalid-theme` になることを確認します。')
    const itT0 = performance.now()
    const projectDirectory = temporaryRoot('sample-cuj3-theme')
    givenStepSync('slides.md だけのプロジェクトがある', () => {
      mkdirSync(projectDirectory, { recursive: true })
      writeFileSync(path.join(projectDirectory, 'slides.md'), '# slides\n')
    })
    const result = whenStepSync('不正な --theme を付けて変換する', () =>
      runPecotv('convert-bad-theme', [
        'slide', 'convert', projectDirectory,
        '--out', temporaryRoot('x.pptx'),
        '--theme', '$(rm -rf /)',
        '--json',
      ]))
    thenStepSync('終了コード 1 で、最後のエラーの種別が invalid-theme になる', () => {
      expect(result.status).toBe(1)
      expect(lastKind(result.stdout)).toBe('invalid-theme')
    })
    thenStepSync('この CUJ の所要時間が上限以内に収まる', () => {
      expect(performance.now() - itT0).toBeLessThan(PER_IT_CEILING_MS)
    })
  }, 60_000)
})
