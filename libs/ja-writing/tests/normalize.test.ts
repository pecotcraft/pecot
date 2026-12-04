import { describe, expect, it } from 'vitest'
import { stepSync } from '../../interface-spec/src/vitest/step.ts'
import { normalize } from '../lib/rules/no-omitted-argument/normalize.ts'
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
})
