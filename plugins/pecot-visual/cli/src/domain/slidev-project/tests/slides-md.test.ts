/**
@module-tag component
*/
// slidesMdSource の検証。frontmatter（theme・title・src）、markdownlint の無効化、
// 2 ページ目以降の src の列、テンプレートの headmatter を書かないことを固定する。

import { describe, expect, it } from 'vitest'

import { slidesMdSource } from '../slides-md.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CREATE')

describe('slidesMdSource', () => {
  it('theme・title・先頭ページの src を frontmatter に置き、残りを src の列にする', async () => {
    await explains('Slidev のプロジェクトの `slides.md` を作成する `slidesMdSource` のテストです。3 ページを渡した場合に、`theme`・`title`・先頭ページの `src` が frontmatter に入り、残りの 2 ページが `src` を持つ区切りとして続くことを確認します。')
    const options = givenStepSync('題とテーマと 3 ページの名前がある', () => ({
      title: 'My Talk',
      theme: 'slidev-theme-sample',
      pages: ['cover', 'agenda', 'end'],
    }))
    const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
    thenStepSync('frontmatter に先頭ページの src を置き、残りの 2 ページを src の区切りとして続ける', () => {
      expect(result).toBe(
        '---\n'
        + 'theme: slidev-theme-sample\n'
        + 'title: My Talk\n'
        + 'src: ./pages/cover.md\n'
        + '---\n'
        + '<!-- markdownlint-disable -->\n'
        + '\n'
        + '---\nsrc: ./pages/agenda.md\n---\n'
        + '\n'
        + '---\nsrc: ./pages/end.md\n---\n',
      )
    })
  })

  it('ページが 1 つの場合は、2 ページ目以降の src の区切りを作成しない', async () => {
    await explains('Slidev のプロジェクトの `slides.md` を作成する `slidesMdSource` のテストです。ページが 1 つの場合に、frontmatter の `src` だけが入り、後ろに続く `src` の区切りが存在しないことを確認します。')
    const options = givenStepSync('題とテーマと 1 ページの名前がある', () => ({ title: 'T', theme: '@scope/slidev-theme-x', pages: ['plain'] }))
    const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
    thenStepSync('frontmatter の src だけがあり、src の区切りは続かない', () => {
      expect(result).toBe(
        '---\n'
        + 'theme: "@scope/slidev-theme-x"\n'
        + 'title: T\n'
        + 'src: ./pages/plain.md\n'
        + '---\n'
        + '<!-- markdownlint-disable -->\n',
      )
    })
  })

  it('ページが存在しない場合は、frontmatter に src を作成しない', async () => {
    await explains('Slidev のプロジェクトの `slides.md` を作成する `slidesMdSource` のテストです。ページの一覧が空の場合に、`theme` と `title` だけの frontmatter になることを確認します。')
    const options = givenStepSync('題とテーマがあり、ページの名前が空になっている', () => ({ title: 'T', theme: 'slidev-theme-x', pages: [] }))
    const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
    thenStepSync('theme と title だけの frontmatter になる', () => {
      expect(result).toBe(
        '---\ntheme: slidev-theme-x\ntitle: T\n---\n<!-- markdownlint-disable -->\n',
      )
    })
  })

  it('テンプレートの headmatter（canvasWidth など）は、slides.md に含めない', async () => {
    await explains('Slidev のプロジェクトの `slides.md` を作成する `slidesMdSource` のテストです。ページを 1 つ渡した場合に、出力に `canvasWidth`・`aspectRatio`・`routerMode` のいずれも含まれないことを確認します。')
    const options = givenStepSync('題とテーマと 1 ページの名前がある', () => ({ title: 'T', theme: 'slidev-theme-x', pages: ['cover'] }))
    const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
    thenStepSync('canvasWidth・aspectRatio・routerMode のいずれも含まれない', () => {
      expect(result).not.toMatch(/canvasWidth|aspectRatio|routerMode/)
    })
  })

  it('YAML として曖昧な title は二重引用符で囲む', async () => {
    await explains('Slidev のプロジェクトの `slides.md` を作成する `slidesMdSource` のテストです。`A: B #1` のように YAML として曖昧になる題を渡した場合に、`title` の値が二重引用符で囲まれることを確認します。')
    const options = givenStepSync('YAML として曖昧な題がある', () => ({ title: 'A: B #1', theme: 'slidev-theme-x', pages: ['cover'] }))
    const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
    thenStepSync('title の値が二重引用符で囲まれる', () => {
      expect(result).toContain('title: "A: B #1"\n')
    })
  })

  it.each(['2024', '1.5', '0x1F', 'true', 'False', 'null', 'yes', 'On', '2024-01-01', '1e3'])(
    'YAML が数値・真偽値・null・日付として読む title %s は、引用符で囲む',
    async (title) => {
      await explains(`Slidev のプロジェクトの \`slides.md\` を作成する \`slidesMdSource\` のテストです。\`${title}\` のように YAML が数値・真偽値・null・日付として読む題を渡した場合に、\`title\` の値が二重引用符で囲まれることを確認します。`)
      const options = givenStepSync('YAML が数値・真偽値・null・日付として読む題がある', () => ({ title, theme: 'slidev-theme-x', pages: ['cover'] }))
      const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
      thenStepSync('title の値が二重引用符で囲まれる', () => {
        expect(result).toContain(`title: ${JSON.stringify(title)}\n`)
      })
    },
  )

  it('数字を含んでいても文字列として読まれる title は、引用符で囲まない', async () => {
    await explains('Slidev のプロジェクトの `slides.md` を作成する `slidesMdSource` のテストです。`Talk 2024` のように数字を含むが文字列として読まれる題を渡した場合に、`title` の値が引用符なしで出力されることを確認します。')
    const options = givenStepSync('数字を含むが文字列として読まれる題がある', () => ({ title: 'Talk 2024', theme: 'slidev-theme-x', pages: ['cover'] }))
    const result = whenStepSync('slides.md の中身を作る', () => slidesMdSource(options))
    thenStepSync('title の値が引用符なしで出力される', () => {
      expect(result).toContain('title: Talk 2024\n')
    })
  })
})
