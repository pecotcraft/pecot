/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import { normalize } from '../src/text/normalize.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'

testFeature('JA_WRITING-COMMAND-LINT')

describe('normalize', () => {
  it('半角の英数字と記号を全角にし、和文に接する空白と改行を除き、英字の語の間の空白を全角の空白にする', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。半角の文字の全角への置き換えと、空白と改行の扱いと、元の文での位置の対応を確認します。')
    const input = givenStepSync('変換する文がある', () => '#1 の PR を\nRun it.')
    const normalized = whenStepSync('英字と和文の混じった文を変換する', () => normalize(input))
    thenStepSync('変換した文と位置の対応が期待どおりになる', () => {
      expect(normalized.text).toBe(['＃１の', 'ＰＲ', 'を', 'Ｒｕｎ', '\u{3000}ｉｔ．'].join(''))
      expect(normalized.origins).toEqual([0, 1, 3, 5, 6, 8, 10, 11, 12, 13, 14, 15, 16])
    })
  })

  it('全角の英数字と記号の連続を 42 字までにし、超えた文字を除いて、続く文字の元の位置を保つ', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。インラインコードを埋めた 150 字の `Ｘ` が 42 字になり、続く文字の元の位置が変わらないことを確認します。')
    const input = givenStepSync('変換する文がある', () => `${'Ｘ'.repeat(150)}を実行する`)
    const normalized = whenStepSync('150 字の Ｘ に「を」が続く文を変換する', () => normalize(input))
    thenStepSync('変換した文と位置の対応が期待どおりになる', () => {
      expect(normalized.text).toBe(`${'Ｘ'.repeat(42)}を実行する`)
      expect(normalized.origins).toEqual([...Array.from({ length: 42 }, (_, index) => index), 150, 151, 152, 153, 154])
    })
  })

  it('除いた空白の前後の全角の英数字と記号も、合わせて 42 字までにする', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。Juman++ が 1 つの形態素にする、空白で並べたインラインコードを、合わせて 42 字までにすることを確認します。')
    const sentence = givenStepSync('空白で並べた Ｘ の文がある', () => `${'Ｘ'.repeat(30)} ${'Ｘ'.repeat(30)}を使う`)
    const codes = whenStepSync('空白で並べた 30 字の Ｘ を 2 つ含む文を変換する', () => normalize(sentence))
    thenStepSync('全角の英数字と記号の連続が 42 字になる', () => {
      expect(codes.text).toBe(`${'Ｘ'.repeat(42)}を使う`)
      expect(codes.origins.slice(28, 33)).toEqual([28, 29, 31, 32, 33])
      expect(codes.origins.at(42)).toBe(61)
    })
  })

  it('記号を挟んだ英字の連続も、合わせて 42 字までにする', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。Juman++ が 1 つの形態素にする、`@` を挟んだ英字の連続を、合わせて 42 字までにすることを確認します。')
    const sentence = givenStepSync('@ を挟んだ英字の文がある', () => `${'a'.repeat(30)}@${'b'.repeat(30)}に送る`)
    const mail = whenStepSync('@ を挟んだ 30 字の英字を 2 つ含む文を変換する', () => normalize(sentence))
    thenStepSync('全角の英数字と記号の連続が 42 字になる', () => {
      expect(mail.text).toBe(`${'ａ'.repeat(30)}＠${'ｂ'.repeat(11)}に送る`)
      expect(mail.origins.at(42)).toBe(61)
    })
  })

  it('漢字の連続を 100 字までにし、超えた文字を除いて、続く文字の元の位置を保つ', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。Juman++ が未定義語の候補を作る漢字の 150 字の連続が 100 字になり、続く文字の元の位置が変わらないことを確認します。')
    const input = givenStepSync('変換する文がある', () => `${'漢'.repeat(150)}を確かめる`)
    const normalized = whenStepSync('150 字の漢字に「を確かめる」が続く文を変換する', () => normalize(input))
    thenStepSync('変換した文と位置の対応が期待どおりになる', () => {
      expect(normalized.text).toBe(`${'漢'.repeat(100)}を確かめる`)
      expect(normalized.origins).toEqual([...Array.from({ length: 100 }, (_, index) => index), 150, 151, 152, 153, 154])
    })
  })

  it('カタカナ・キリル文字・ひらがなの連続も、それぞれ 100 字までにする', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。長音を含むカタカナ、キリル文字、ひらがな、括弧に続くひらがなの 150 字の連続が、それぞれ 100 字になることを確認します。')
    const sentences = givenStepSync('4 種類の 150 字の連続を含む文がある', () => [
      `${'カー'.repeat(75)}を使う`,
      `${'Ж'.repeat(150)}を使う`,
      `${'ぬ'.repeat(150)}画面`,
      `〘注〙${'あ'.repeat(150)}、画面を表示する`,
    ])
    const runs = whenStepSync('4 種類の 150 字の連続を含む文を変換する', () => sentences.map(sentence => normalize(sentence)))
    thenStepSync('どの連続も 100 字になる', () => {
      expect(runs.map(run => run.text)).toEqual([
        `${'カー'.repeat(50)}を使う`,
        `${'Ж'.repeat(100)}を使う`,
        `${'ぬ'.repeat(100)}画面`,
        `〘注〙${'あ'.repeat(100)}、画面を表示する`,
      ])
      expect(runs[3]?.origins.at(103)).toBe(153)
    })
  })

  it('除いた改行の前後の漢字を 1 つの連続として数える', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。Juman++ は改行を読まないため、改行を挟んだ漢字 60 字と 60 字を合わせて 100 字までにすることを確認します。')
    const input = givenStepSync('変換する文がある', () => `${'漢'.repeat(60)}\n${'漢'.repeat(60)}を使う`)
    const normalized = whenStepSync('改行を挟んだ 60 字の漢字を 2 つ含む文を変換する', () => normalize(input))
    thenStepSync('漢字の連続が 100 字になる', () => {
      expect(normalized.text).toBe(`${'漢'.repeat(100)}を使う`)
      expect(normalized.origins.at(99)).toBe(100)
      expect(normalized.origins.at(100)).toBe(121)
    })
  })

  it('一方の種類の上限で除いた文字を、もう一方の種類の連続に数えない', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。全角の英数字と記号の 42 字の上限で除いた「～」と「ａ」を、カタカナとアルファベットの連続の長さに数えないことを確認します。')
    const sentences = givenStepSync('「～」の連続の後に「カ」の続く文と、「ａ」の連続の後に「é」の続く文がある', () => ({
      tilde: `${'～'.repeat(150)}${'カ'.repeat(10)}を使う`,
      latin: `${'ａ'.repeat(150)}${'é'.repeat(10)}を使う`,
    }))
    const tilde = whenStepSync('150 字の「～」に「カ」10 字が続く文を変換する', () => normalize(sentences.tilde))
    const latin = whenStepSync('150 字の「ａ」に「é」10 字が続く文を変換する', () => normalize(sentences.latin))
    thenStepSync('除いた文字の後の文字が残る', () => {
      expect(tilde.text).toBe(`${'～'.repeat(42)}${'カ'.repeat(10)}を使う`)
      expect(latin.text).toBe(`${'ａ'.repeat(42)}${'é'.repeat(10)}を使う`)
    })
  })

  it('漢字とカタカナを交互に並べた文字は、どちらの種類の連続にもならない', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。Juman++ は種類ごとに連続を数えるため、漢字とカタカナを交互に並べた 150 字を除かないことを確認します。')
    const text = `${'漢カ'.repeat(75)}を使う`
    const input = givenStepSync('変換する文がある', () => text)
    const normalized = whenStepSync('漢字とカタカナを交互に並べた 150 字を含む文を変換する', () => normalize(input))
    thenStepSync('変換した文が元の文と同じ', () => {
      expect(normalized.text).toBe(text)
    })
  })
})
