/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { parseThemeSpec, ThemeSpecError } from '../theme-spec.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_SYNC')

const OK_CASES: readonly (readonly [string, string, unknown])[] = [
  ['git+https とタグ', 'git+https://git.example.com/acme/theme.git#1.2.3', { kind: 'git', url: 'https://git.example.com/acme/theme.git', tag: '1.2.3' }],
  ['先頭に v を付けたタグ', 'git+https://git.example.com/acme/theme.git#v1.2.3', { kind: 'git', url: 'https://git.example.com/acme/theme.git', tag: 'v1.2.3' }],
  ['git+ssh', 'git+ssh://git@git.example.com/acme/theme.git#2.0.0', { kind: 'git', url: 'ssh://git@git.example.com/acme/theme.git', tag: '2.0.0' }],
  ['プレリリース', 'git+https://git.example.com/acme/theme.git#1.0.0-rc.1', { kind: 'git', url: 'https://git.example.com/acme/theme.git', tag: '1.0.0-rc.1' }],
  ['ビルドメタデータ', 'git+https://git.example.com/acme/theme.git#1.0.0+build.5', { kind: 'git', url: 'https://git.example.com/acme/theme.git', tag: '1.0.0+build.5' }],
  ['プレリリースとビルドメタデータ', 'git+https://git.example.com/acme/theme.git#v1.0.0-alpha.1+exp.sha', { kind: 'git', url: 'https://git.example.com/acme/theme.git', tag: 'v1.0.0-alpha.1+exp.sha' }],
  ['git+file（ローカルの bare リポジトリ）', 'git+file:///work/theme.git#v1.0.0', { kind: 'git', url: 'file:///work/theme.git', tag: 'v1.0.0' }],
  ['file の相対パス', 'file:../theme', { kind: 'file', path: '../theme' }],
  ['file の絶対パス', 'file:/work/theme', { kind: 'file', path: '/work/theme' }],
]

const REJECT_CASES: readonly (readonly [string, string, string])[] = [
  ['タグ無し', 'git+https://git.example.com/acme/theme.git', 'tag-required'],
  ['空のタグ', 'git+https://git.example.com/acme/theme.git#', 'tag-required'],
  ['ブランチ名', 'git+https://git.example.com/acme/theme.git#main', 'tag-format'],
  ['短縮 SHA', 'git+https://git.example.com/acme/theme.git#a1b2c3d', 'tag-format'],
  ['40 桁 SHA', 'git+https://git.example.com/acme/theme.git#0123456789abcdef0123456789abcdef01234567', 'tag-format'],
  ['先行ゼロ', 'git+https://git.example.com/acme/theme.git#01.2.3', 'tag-format'],
  ['要素が足りない版', 'git+https://git.example.com/acme/theme.git#1.2', 'tag-format'],
  ['semver 範囲', 'git+https://git.example.com/acme/theme.git#semver:^1.0.0', 'semver-range'],
  ['プレリリースが空', 'git+https://git.example.com/acme/theme.git#1.0.0-', 'tag-format'],
  ['ビルドメタデータが空', 'git+https://git.example.com/acme/theme.git#1.0.0+', 'tag-format'],
  ['file の中身が空', 'file:', 'unsupported-spec'],
]

function thrownBy(text: string): unknown {
  try {
    parseThemeSpec(text)
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

describe('parseThemeSpec', () => {
  it.each(OK_CASES)('テーマの指定が「%s」の形の場合は、種類と url またはパスに分解する', async (_label, text, expected) => {
    await explains(`テーマの指定の文字列を解析する \`parseThemeSpec\` のテストです。「${_label}」の形（\`${text}\`）を渡した場合に、期待した種類・url・タグまたはパスに分解されることを確認します。`)
    const spec = givenStepSync(`テーマの指定「${_label}」の文字列がある`, () => text)
    const actual = whenStepSync('テーマの指定を解析する', () => parseThemeSpec(spec))
    thenStepSync('期待した種類・url・タグまたはパスに分解される', () => {
      expect(actual).toEqual(expected)
    })
  })

  it.each(REJECT_CASES)('テーマの指定が「%s」の場合は、エラーを返す', async (_label, text, reason) => {
    await explains(`テーマの指定の文字列を解析する \`parseThemeSpec\` のテストです。「${_label}」（\`${text}\`）を渡した場合に、理由 \`${reason}\` の \`ThemeSpecError\` が発生することを確認します。`)
    const spec = givenStepSync(`解析に失敗するテーマの指定「${_label}」の文字列がある`, () => text)
    const thrown = whenStepSync('テーマの指定を解析して例外を受け取る', () => thrownBy(spec))
    thenStepSync('理由を持つ ThemeSpecError が発生する', () => {
      expect(thrown).toMatchObject({ name: 'ThemeSpecError', reason })
    })
  })

  it('タグの書式でない指定は、どれも同じ invalid tag format のメッセージで拒否する', async () => {
    await explains('テーマの指定の文字列を解析する `parseThemeSpec` のテストです。ブランチ名・短縮 SHA・40 桁の SHA をタグとして渡した場合に、どれも `invalid tag format` を含む例外が発生することを確認します。')
    const specs = givenStepSync('ブランチ名・短縮 SHA・40 桁の SHA をタグにしたテーマの指定がある', () =>
      ['main', 'a1b2c3d', '0123456789abcdef0123456789abcdef01234567'].map(tag => `git+https://git.example.com/acme/theme.git#${tag}`))
    const thrown = whenStepSync('それぞれのテーマの指定を解析して例外を受け取る', () => specs.map(spec => thrownBy(spec)))
    thenStepSync('どれも invalid tag format を含む例外が発生する', () => {
      expect(thrown).toHaveLength(3)
      for (const error of thrown) {
        expect(error).toBeInstanceOf(Error)
        expect(error instanceof Error ? error.message : '').toMatch(/invalid tag format.*\(fix: /u)
      }
    })
  })

  it('git でも file でもない指定は、ThemeSpecError で拒否する', async () => {
    await explains('テーマの指定の文字列を解析する `parseThemeSpec` のテストです。`^1.0.0` や `git+` のない `https://` の url を渡した場合に、`ThemeSpecError` が発生することを確認します。')
    const specs = givenStepSync('git でも file でもないテーマの指定が 2 つある', () => ['^1.0.0', 'https://git.example.com/acme/theme.git#1.0.0'])
    const thrown = whenStepSync('それぞれのテーマの指定を解析して例外を受け取る', () => specs.map(spec => thrownBy(spec)))
    thenStepSync('どちらも ThemeSpecError が発生する', () => {
      expect(thrown).toHaveLength(2)
      for (const error of thrown) expect(error).toBeInstanceOf(ThemeSpecError)
    })
  })
})
