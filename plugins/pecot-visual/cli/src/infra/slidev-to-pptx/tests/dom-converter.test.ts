/**
@module-tag component-integration
*/
/* eslint-disable unicorn/name-replacements
   -- 対象 API (readSlidesTitle) と 'presDir' 命名は infra 側で確定 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { readSlidesTitle } from '../dom-converter.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStep, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('readSlidesTitle', () => {
  const logger = { info: vi.fn(), verbose: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }
  let workDir: string

  beforeAll(async () => {
    workDir = await mkdtemp(path.join(tmpdir(), 'pecotv-readSlidesTitle-'))
  })

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true })
  })

  async function writeSlidesMd(content: string): Promise<string> {
    const presDir = path.join(workDir, `pres-${Date.now().toString()}-${Math.random().toString(36).slice(2, 8)}`)
    await mkdir(presDir, { recursive: true })
    await writeFile(path.join(presDir, 'slides.md'), content, 'utf8')
    return presDir
  }

  it('frontmatter の title を取得する', async () => {
    await explains('スライドのタイトルを読み取る `readSlidesTitle` のテストです。`slides.md` の frontmatter に `title` がある場合に、その値を返すことを確認します。')
    const presDir = await givenStep('title を持つ slides.md を書く', async () => await writeSlidesMd('---\ntitle: Hello World\n---\n\n# Hi'))
    const title = await whenStep('スライドのタイトルを読み取る', async () => await readSlidesTitle(presDir, logger))
    await thenStep('タイトルが Hello World になる', () => {
      expect(title).toBe('Hello World')
    })
  })

  it('title が引用符で囲まれている場合は、引用符を取り除いて返す', async () => {
    await explains('`slides.md` の frontmatter の `title` が引用符で囲まれている場合のテストです。引用符を取り除いた値（`Quoted Title`）を返すことを確認します。')
    const presDir = await givenStep('引用符付きの title を持つ slides.md を書く', async () => await writeSlidesMd('---\ntitle: \'Quoted Title\'\n---\n'))
    const title = await whenStep('スライドのタイトルを読み取る', async () => await readSlidesTitle(presDir, logger))
    await thenStep('タイトルが Quoted Title になる', () => {
      expect(title).toBe('Quoted Title')
    })
  })

  it('frontmatter が存在しない場合は、null を返す', async () => {
    await explains('`slides.md` に frontmatter が存在しない場合の、`readSlidesTitle` のテストです。`null` を返すことを確認します。')
    const presDir = await givenStep('frontmatter の無い slides.md を書く', async () => await writeSlidesMd('# No frontmatter\n'))
    const title = await whenStep('スライドのタイトルを読み取る', async () => await readSlidesTitle(presDir, logger))
    await thenStep('タイトルが null になる', () => {
      expect(title).toBeNull()
    })
  })

  it('frontmatter に title が存在しない場合は、null を返す', async () => {
    await explains('`slides.md` の frontmatter に `title` が存在しない場合の、`readSlidesTitle` のテストです。`null` を返すことを確認します。')
    const presDir = await givenStep('title の無い frontmatter の slides.md を書く', async () => await writeSlidesMd('---\ntheme: default\n---\n# Hi'))
    const title = await whenStep('スライドのタイトルを読み取る', async () => await readSlidesTitle(presDir, logger))
    await thenStep('タイトルが null になる', () => {
      expect(title).toBeNull()
    })
  })

  it('slides.md が存在しない場合は、警告をログに記録して null を返す', async () => {
    await explains('`slides.md` が存在しないディレクトリを渡した場合のテストです。警告を 1 回だけログに記録し、`null` を返すことを確認します。')
    const { missingDir, warn, warnLogger } = givenStepSync('slides.md の無いディレクトリと、警告を記録するロガーがある', () => {
      const warn = vi.fn()
      return { missingDir: path.join(workDir, 'no-such-dir'), warn, warnLogger: { ...logger, warn } }
    })
    const result = await whenStep('slides.md の無いディレクトリでタイトルを読み取る', async () => await readSlidesTitle(missingDir, warnLogger))
    await thenStep('結果が null で、警告が 1 回出ている', () => {
      expect(result).toBeNull()
      expect(warn).toHaveBeenCalledOnce()
    })
  })
})
/* eslint-enable unicorn/name-replacements */
