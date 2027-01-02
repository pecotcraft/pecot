/**
@module-tag component
*/
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { findDiagramProjectDirectory } from '../diagram-project-directory.js'
import type { ThemeFiles } from '../ports.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-DRAWIO_CREATE')

// I/O 境界の port だけを差し替える。slides.md を持つ dir を渡す。
function filesWithSlides(...directories: readonly string[]): ThemeFiles {
  const present = new Set(directories.map(directory => path.join(directory, 'slides.md')))
  return {
    readText: file => Promise.resolve(present.has(file) ? '---\ntheme: x\n---\n' : undefined),
    listFiles: () => Promise.resolve([]),
  }
}

describe('findDiagramProjectDirectory', () => {
  it('slides.md を持つ祖先の public/ の下の図は、その祖先を返す', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。`slides.md` を持つ祖先の `public/` の下にある図を渡した場合に、その祖先のパスを返すことを確認します。')
    const files = givenStepSync('slides.md を持つ Slidev のプロジェクトがある', () => filesWithSlides('/work/talk'))
    const found = await whenStep('図から Slidev のプロジェクトを探す', () => findDiagramProjectDirectory(files, '/work/talk/public/slides/diagrams/a.drawio'))
    thenStepSync('Slidev のプロジェクトのパスが返る', () => {
      expect(found).toBe('/work/talk')
    })
  })

  it('public/ の直下にある図でも、その祖先の Slidev のプロジェクトを返す', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。`public/` の直下に置いた図を渡した場合にも、`slides.md` を持つ祖先のパスを返すことを確認します。')
    const files = givenStepSync('slides.md を持つ Slidev のプロジェクトがある', () => filesWithSlides('/work/talk'))
    const found = await whenStep('図から Slidev のプロジェクトを探す', () => findDiagramProjectDirectory(files, '/work/talk/public/a.drawio'))
    thenStepSync('Slidev のプロジェクトのパスが返る', () => {
      expect(found).toBe('/work/talk')
    })
  })

  it('public/ の外にある図は、祖先が slides.md を持っていても Slidev のプロジェクトとして見つからない', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。`.pecotv/work`・`pages`・Slidev のプロジェクトの直下のように `public/` の外にある図を渡した場合に、`undefined` を返すことを確認します。')
    const files = givenStepSync('slides.md を持つ Slidev のプロジェクトがある', () => filesWithSlides('/work/talk'))
    const found = await whenStep('public/ の外の 3 つの図から Slidev のプロジェクトを探す', async () => [
      await findDiagramProjectDirectory(files, '/work/talk/.pecotv/work/a.drawio'),
      await findDiagramProjectDirectory(files, '/work/talk/pages/a.drawio'),
      await findDiagramProjectDirectory(files, '/work/talk/a.drawio'),
    ])
    thenStepSync('どの図も Slidev のプロジェクトとして見つからない', () => {
      expect(found).toStrictEqual([undefined, undefined, undefined])
    })
  })

  it('slides.md を持つ祖先が存在しない場合は、Slidev のプロジェクトとして見つからない', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。どの祖先にも `slides.md` が存在しない場合に、`undefined` を返すことを確認します。')
    const files = givenStepSync('どの祖先にも slides.md が存在しない', () => filesWithSlides())
    const found = await whenStep('図から Slidev のプロジェクトを探す', () => findDiagramProjectDirectory(files, '/work/talk/public/a.drawio'))
    thenStepSync('Slidev のプロジェクトが見つからない', () => {
      expect(found).toBeUndefined()
    })
  })

  it('public が slides.md を持つ dir の直下でない階層にある場合は、Slidev のプロジェクトとして見つからない', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。`/work/talk/docs/public/a.drawio` のように、`public` が Slidev のプロジェクトの直下にない図を渡した場合に、`undefined` を返すことを確認します。')
    const files = givenStepSync('slides.md を持つ Slidev のプロジェクトがある', () => filesWithSlides('/work/talk'))
    const found = await whenStep('図から Slidev のプロジェクトを探す', () => findDiagramProjectDirectory(files, '/work/talk/docs/public/a.drawio'))
    thenStepSync('Slidev のプロジェクトが見つからない', () => {
      expect(found).toBeUndefined()
    })
  })

  it('Slidev のプロジェクトが入れ子になっている場合は、図に最も近い Slidev のプロジェクトを返す', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。`/work` と `/work/talk` の両方が `slides.md` を持つ場合に、図に近い `/work/talk` を返すことを確認します。')
    const files = givenStepSync('入れ子の 2 つの Slidev のプロジェクトがある', () => filesWithSlides('/work', '/work/talk'))
    const found = await whenStep('図から Slidev のプロジェクトを探す', () => findDiagramProjectDirectory(files, '/work/talk/public/a.drawio'))
    thenStepSync('Slidev のプロジェクトのパスが返る', () => {
      expect(found).toBe('/work/talk')
    })
  })

  it('ルートディレクトリ直下の図は、Slidev のプロジェクトとして見つからない', async () => {
    await explains('図のファイルから、それを使う Slidev のプロジェクトを探す `findDiagramProjectDirectory` のテストです。ルートディレクトリが `slides.md` を持つ場合でも、その直下の `/a.drawio` を渡したときに `undefined` を返すことを確認します。')
    const files = givenStepSync('ルートディレクトリに slides.md がある', () => filesWithSlides('/'))
    const found = await whenStep('図から Slidev のプロジェクトを探す', () => findDiagramProjectDirectory(files, '/a.drawio'))
    thenStepSync('Slidev のプロジェクトが見つからない', () => {
      expect(found).toBeUndefined()
    })
  })
})
