/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'
import { outcomeOf, replay, replayAsync, settledOf } from '../src/vitest/outcome.js'
import { givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../src/vitest/step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const returnsAnswer = (): number => 42
const resolvesDone = (): Promise<string> => Promise.resolve('done')

describe('outcomeOf', () => {
  it('本体が値を返すと、例外の無い結果としてその値を持つ', async () => {
    await explains('When の step で結果を値として受け取る `outcomeOf` のテストです。本体が値を返した場合に、例外が無いことと、その値を持つ結果を返すことを確認します。')
    const body = givenStepSync('42 を返す本体がある', () => returnsAnswer)
    const outcome = whenStepSync('outcomeOf に本体を渡す', () => outcomeOf(body))
    thenStepSync('例外の無い、値 42 の結果を返す', () => {
      expect(outcome).toEqual({ threw: false, value: 42 })
    })
  })

  it('本体が例外を発生させると、例外を外へ出さずに結果として持つ', async () => {
    await explains('When の step で例外を値として受け取る `outcomeOf` のテストです。本体が例外を発生させた場合に、例外を呼び出し元へ発生させず、同じ例外を持つ結果を返すことを確認します。')
    const thrown = givenStepSync('本体の発生させる例外を用意する', () => new TypeError('型が違う'))
    const outcome = whenStepSync('例外を発生させる本体を outcomeOf に渡す', () => outcomeOf(() => {
      throw thrown
    }))
    thenStepSync('同じ例外を持つ結果を返す', () => {
      expect(outcome).toEqual({ threw: true, error: thrown })
    })
  })
})

describe('settledOf', () => {
  it('本体の Promise が解決すると、例外の無い結果としてその値を持つ', async () => {
    await explains('非同期の本体の結果を値として受け取る `settledOf` のテストです。本体の Promise が解決した場合に、例外が無いことと、解決した値を持つ結果を返すことを確認します。')
    const body = givenStepSync('done で解決する本体がある', () => resolvesDone)
    const outcome = await whenStep('settledOf に本体を渡す', () => settledOf(body))
    await thenStep('例外の無い、値 done の結果を返す', () => {
      expect(outcome).toEqual({ threw: false, value: 'done' })
    })
  })

  it('本体の Promise が拒否されると、拒否の理由を結果として持つ', async () => {
    await explains('非同期の本体の結果を値として受け取る `settledOf` のテストです。本体の Promise が拒否された場合に、拒否の理由を呼び出し元へ発生させず、その理由を持つ結果を返すことを確認します。')
    const thrown = givenStepSync('本体が拒否の理由にする例外がある', () => new Error('boom'))
    const outcome = await whenStep('拒否される本体を settledOf に渡す', () => settledOf(() => Promise.reject(thrown)))
    await thenStep('拒否の理由を持つ結果を返す', () => {
      expect(outcome).toEqual({ threw: true, error: thrown })
    })
  })
})

describe('replay', () => {
  it('例外の無い結果を渡すと、その値を返す', async () => {
    await explains('Then の step で結果を matcher に渡す `replay` のテストです。例外の無い結果を渡した場合に、結果の値をそのまま返すことを確認します。')
    const outcome = givenStepSync('値 7 の結果がある', () => outcomeOf(() => 7))
    const value = whenStepSync('replay に結果を渡す', () => replay(outcome))
    thenStepSync('7 を返す', () => {
      expect(value).toBe(7)
    })
  })

  it('例外を持つ結果を渡すと、同じ例外を発生させる', async () => {
    await explains('Then の step で結果を matcher に渡す `replay` のテストです。例外を持つ結果を渡した場合に、同じ例外を再度発生させ、`toThrow` でそのまま確かめられることを確認します。')
    const thrown = givenStepSync('例外を発生させた本体がある', () => new TypeError('型が違う'))
    const outcome = whenStepSync('本体を outcomeOf で受け取る', () => outcomeOf(() => {
      throw thrown
    }))
    thenStepSync('replay が同じ例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(thrown)
    })
  })
})

describe('replayAsync', () => {
  it('例外の無い結果を渡すと、その値で解決する Promise を返す', async () => {
    await explains('Then の step で結果を `.resolves` の matcher に渡す `replayAsync` のテストです。例外の無い結果を渡した場合に、結果の値で解決する Promise を返すことを確認します。')
    const answer = givenStepSync('値 7 を返す本体がある', () => 7)
    const outcome = whenStepSync('本体を outcomeOf で受け取る', () => outcomeOf(() => answer))
    await thenStep('replayAsync が 7 で解決する', async () => {
      await expect(replayAsync(outcome)).resolves.toBe(7)
    })
  })

  it('例外を持つ結果を渡すと、同じ例外で拒否される Promise を返す', async () => {
    await explains('Then の step で結果を `.rejects` の matcher に渡す `replayAsync` のテストです。例外を持つ結果を渡した場合に、同じ例外で拒否される Promise を返し、`.rejects` でそのまま確かめられることを確認します。')
    const thrown = givenStepSync('拒否の理由にする例外がある', () => new Error('boom'))
    const outcome = await whenStep('拒否される本体を settledOf で受け取る', () => settledOf(() => Promise.reject(thrown)))
    await thenStep('replayAsync が同じ例外で拒否される', async () => {
      await expect(replayAsync(outcome)).rejects.toBe(thrown)
    })
  })
})
