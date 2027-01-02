/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { isGenericFamily, webFontsFor } from '../web-fonts.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-DRAWIO_EXPORT')

const BASE = 'https://fonts.googleapis.com/css2?'

describe('webFontsFor', () => {
  it('書体ごとに太さ 400 から 700 の family を指定し、読み込みの指定を書体と太さの順に並べる', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。複数の書体を渡した場合に、書体ごとに太さ 400 から 700 までを指定したスタイルシートの URL を作成し、読み込みの指定を書体と太さの順に並べることを確認します。')
    const families = givenStepSync('Inter と Noto Sans JP の 2 つの書体名がある', () => ['Inter', 'Noto Sans JP'])
    const fonts = whenStepSync('書体の読み込み情報を作成する', () => webFontsFor(families))
    thenStepSync('太さ 400 から 700 を指定した URL と、書体と太さの順の読み込みの指定を返す', () => {
      expect(fonts.stylesheetUrl).toBe(
        `${BASE}family=Inter:wght@400;500;600;700&family=Noto+Sans+JP:wght@400;500;600;700&display=swap`,
      )
      expect(fonts.families).toEqual([
        { name: 'Inter', specifiers: ['400 16px "Inter"', '500 16px "Inter"', '600 16px "Inter"', '700 16px "Inter"'] },
        { name: 'Noto Sans JP', specifiers: ['400 16px "Noto Sans JP"', '500 16px "Noto Sans JP"', '600 16px "Noto Sans JP"', '700 16px "Noto Sans JP"'] },
      ])
    })
  })

  it('総称の書体名は、スタイルシートの URL と読み込みの指定から除外する', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。`sans-serif` や `Monospace` のような総称の書体名を渡した場合に、URL と読み込みの指定から除外し、通常の書体名だけを残すことを確認します。')
    const families = givenStepSync('通常の書体名と 2 つの総称の書体名がある', () => ['Test Sans', 'sans-serif', 'Monospace'])
    const fonts = whenStepSync('書体の読み込み情報を作成する', () => webFontsFor(families))
    thenStepSync('通常の書体名だけを含む URL と読み込みの指定を返す', () => {
      expect(fonts.stylesheetUrl).toBe(`${BASE}family=Test+Sans:wght@400;500;600;700&display=swap`)
      expect(fonts.families.map(({ name }) => name)).toEqual(['Test Sans'])
    })
  })

  it('総称の書体名だけの場合は、スタイルシートの URL を作成せず、読み込みの指定を空にする', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。総称の書体名だけを渡した場合と、空の配列を渡した場合に、URL が `undefined` で 読み込みの指定が空になることを確認します。')
    const inputs = givenStepSync('総称の書体名だけの配列と、空の配列がある', () => ({ generic: ['sans-serif'], empty: new Array<string>() }))
    const results = whenStepSync('それぞれの書体の読み込み情報を作成する', () => ({
      generic: webFontsFor(inputs.generic),
      empty: webFontsFor(inputs.empty),
    }))
    thenStepSync('どちらも URL は未定義で、読み込みの指定は空になる', () => {
      expect(results.generic).toEqual({ stylesheetUrl: undefined, families: [] })
      expect(results.empty).toEqual({ stylesheetUrl: undefined, families: [] })
    })
  })

  it('大文字と小文字の違いと前後の空白を除いて重複をなくし、最初に指定した綴りを残す', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。`Inter` と `inter` のように、大文字と小文字や前後の空白だけが異なる書体名と、空の書体名を渡した場合に、最初の綴りの 1 つだけを残すことを確認します。')
    const families = givenStepSync('大文字と小文字や前後の空白だけが異なる書体名と、空の書体名がある', () => ['Inter', ' inter ', 'INTER', '', '  '])
    const fonts = whenStepSync('書体の読み込み情報を作成する', () => webFontsFor(families))
    thenStepSync('最初の綴りの 1 つだけを含む URL と読み込みの指定を返す', () => {
      expect(fonts.stylesheetUrl).toBe(`${BASE}family=Inter:wght@400;500;600;700&display=swap`)
      expect(fonts.families.map(({ name }) => name)).toEqual(['Inter'])
    })
  })

  it('書体名の空白は + に、アポストロフィは %27 に変換する', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。空白とアポストロフィを含む書体名を渡した場合に、URL の中で空白が `+`、アポストロフィが `%27` に変換されることを確認します。')
    const families = givenStepSync('空白とアポストロフィを含む書体名がある', () => ['O\'Neil Sans'])
    const fonts = whenStepSync('書体の読み込み情報を作成する', () => webFontsFor(families))
    thenStepSync('空白を + に、アポストロフィを %27 に変換した URL を返す', () => {
      expect(fonts.stylesheetUrl).toBe(`${BASE}family=O%27Neil+Sans:wght@400;500;600;700&display=swap`)
      expect(fonts.stylesheetUrl).not.toContain('\'')
    })
  })

  it('書体名に & や # が含まれる場合は、URL の区切りとして解釈されないように変換する', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。`A&B#C` のように URL の区切りと同じ文字を含む書体名を渡した場合に、`%26` と `%23` に変換されることを確認します。')
    const families = givenStepSync('& と # を含む書体名がある', () => ['A&B#C'])
    const fonts = whenStepSync('書体の読み込み情報を作成する', () => webFontsFor(families))
    thenStepSync('& と # を %26 と %23 に変換した URL を返す', () => {
      expect(fonts.stylesheetUrl).toBe(`${BASE}family=A%26B%23C:wght@400;500;600;700&display=swap`)
    })
  })

  it('読み込みの指定の書体名に含まれる二重引用符とバックスラッシュは、エスケープする', async () => {
    await explains('書体名から Web フォントの読み込み情報を作成する `webFontsFor` のテストです。書体名に二重引用符とバックスラッシュが含まれる場合に、読み込みの指定の中でバックスラッシュを付けてエスケープすることを確認します。')
    const families = givenStepSync('二重引用符を含む書体名と、バックスラッシュを含む書体名がある', () => ['Say "Hi"', String.raw`Back\slash`])
    const fonts = whenStepSync('書体の読み込み情報を作成する', () => webFontsFor(families))
    thenStepSync('読み込みの指定の二重引用符とバックスラッシュがエスケープされる', () => {
      expect(fonts.families[0]?.specifiers[0]).toBe(String.raw`400 16px "Say \"Hi\""`)
      expect(fonts.families[1]?.specifiers[0]).toBe(String.raw`400 16px "Back\\slash"`)
    })
  })
})

describe('isGenericFamily', () => {
  it('総称の書体名は、大文字と小文字や空白の違いを除いて true と判定し、通常の書体名は false と判定する', async () => {
    await explains('書体名が総称かどうかを判定する `isGenericFamily` のテストです。`Sans-Serif` や `cursive` のような総称の書体名に対して `true` を返し、`Inter` や空文字に対して `false` を返すことを確認します。')
    const names = givenStepSync('大文字と空白を含む総称の書体名、総称の書体名、通常の書体名、空文字がある', () => ({
      sansSerif: ' Sans-Serif ',
      cursive: 'cursive',
      inter: 'Inter',
      empty: '',
    }))
    const results = whenStepSync('それぞれが総称かを判定する', () => ({
      sansSerif: isGenericFamily(names.sansSerif),
      cursive: isGenericFamily(names.cursive),
      inter: isGenericFamily(names.inter),
      empty: isGenericFamily(names.empty),
    }))
    thenStepSync('総称の書体名は true、通常の書体名と空文字は false と判定する', () => {
      expect(results.sansSerif).toBe(true)
      expect(results.cursive).toBe(true)
      expect(results.inter).toBe(false)
      expect(results.empty).toBe(false)
    })
  })
})
