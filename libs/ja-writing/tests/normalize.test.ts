import { describe, expect, it } from 'vitest'
import { stepSync } from '../../interface-spec/src/vitest/step.ts'
import { normalize } from '../lib/text/normalize.ts'
import { explains } from './helpers/explains.ts'

describe('normalize', () => {
  it('半角の英数字と記号を全角にし、和文に接する空白と改行を除き、英字の語の間の空白を全角の空白にする', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。半角の文字の全角への置き換えと、空白と改行の扱いと、元の文での位置の対応を確認します。')
    const normalized = stepSync('英字と和文の混じった文を変換する', () => normalize('#1 の PR を\nRun it.'))
    stepSync('変換した文と位置の対応を比べる', () => {
      expect(normalized.text).toBe(['＃１の', 'ＰＲ', 'を', 'Ｒｕｎ', '\u{3000}ｉｔ．'].join(''))
      expect(normalized.origins).toEqual([0, 1, 3, 5, 6, 8, 10, 11, 12, 13, 14, 15, 16])
    })
  })

  it('全角の英数字と記号の連続を 42 字までにし、超えた文字を除いて、続く文字の元の位置を保つ', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。インラインコードを埋めた 150 字の `Ｘ` が 42 字になり、続く文字の元の位置が変わらないことを確認します。')
    const normalized = stepSync('150 字の Ｘ に「を」が続く文を変換する', () => normalize(`${'Ｘ'.repeat(150)}を実行する`))
    stepSync('変換した文と位置の対応を比べる', () => {
      expect(normalized.text).toBe(`${'Ｘ'.repeat(42)}を実行する`)
      expect(normalized.origins).toEqual([...Array.from({ length: 42 }, (_, index) => index), 150, 151, 152, 153, 154])
    })
  })

  it('除いた空白の前後と、記号を挟んだ英字の連続も、合わせて 42 字までにする', async () => {
    await explains('KNP に渡す文を作る `normalize` のテストです。Juman++ が 1 つの形態素にする、空白で並べたインラインコードと、`@` を挟んだ英字の連続を、合わせて 42 字までにすることを確認します。')
    const codes = stepSync('空白で並べた 30 字の Ｘ を 2 つ含む文を変換する', () => normalize(`${'Ｘ'.repeat(30)} ${'Ｘ'.repeat(30)}を使う`))
    const mail = stepSync('@ を挟んだ 30 字の英字を 2 つ含む文を変換する', () => normalize(`${'a'.repeat(30)}@${'b'.repeat(30)}に送る`))
    stepSync('どちらも全角の英数字と記号の連続が 42 字になることを比べる', () => {
      expect(codes.text).toBe(`${'Ｘ'.repeat(42)}を使う`)
      expect(codes.origins.slice(28, 33)).toEqual([28, 29, 31, 32, 33])
      expect(codes.origins.at(42)).toBe(61)
      expect(mail.text).toBe(`${'ａ'.repeat(30)}＠${'ｂ'.repeat(11)}に送る`)
      expect(mail.origins.at(42)).toBe(61)
    })
  })
})
