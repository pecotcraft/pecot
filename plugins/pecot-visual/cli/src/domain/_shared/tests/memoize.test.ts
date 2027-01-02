/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { memoizeAsync } from '../memoize.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStep, thenStep, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('memoizeAsync', () => {
  it('並行に呼んでも create は 1 回だけ実行され、同じ結果を返す', async () => {
    await explains('非同期の関数の結果を保持する `memoizeAsync` のテストです。2 回並行して呼び出した場合に、生成する関数は 1 回だけ実行され、どちらの呼び出しも同じ結果を返すことを確認します。')
    let calls = 0
    const get = await givenStep('結果を保持する関数がある', () => memoizeAsync(async () => {
      calls += 1
      await Promise.resolve()
      return { value: 'loaded' }
    }))

    const [first, second] = await whenStep('2 回並行して呼ぶ', async () => await Promise.all([get(), get()]))

    await thenStep('生成する関数は 1 回だけ実行され、同じ結果を返す', () => {
      expect(calls).toBe(1)
      expect(first).toEqual({ value: 'loaded' })
      expect(second).toBe(first)
    })
  })

  it('生成する関数が偽になる値を返す場合でも、再実行しない', async () => {
    await explains('非同期の関数の結果を保持する `memoizeAsync` のテストです。生成する関数が `0` のような偽になる値を返した場合でも、2 回目の呼び出しで再実行しないことを確認します。')
    let calls = 0
    const get = await givenStep('偽になる値を返す生成する関数で、結果を保持する関数がある', () => memoizeAsync(async () => {
      calls += 1
      await Promise.resolve()
      return 0
    }))

    await whenStep('2 回呼ぶ', async () => {
      await get()
      await get()
    })

    await thenStep('生成する関数は 1 回だけ実行される', () => {
      expect(calls).toBe(1)
    })
  })

  it('生成する関数が reject した場合は、結果を保持せず、次の呼び出しで再実行する', async () => {
    await explains('非同期の関数の結果を保持する `memoizeAsync` のテストです。1 回目の呼び出しで生成する関数が reject した場合に、失敗を保持せず、2 回目の呼び出しで再実行して成功することを確認します。')
    let calls = 0
    const get = await givenStep('1 回目だけ reject する生成する関数で、結果を保持する関数がある', () => memoizeAsync(async () => {
      calls += 1
      await Promise.resolve()
      if (calls === 1) throw new Error('first failure')
      return 'recovered'
    }))

    const failure = await whenStep('1 回目を呼ぶ', async () => await rejectionOf(get()))
    const recovered = await whenStep('2 回目を呼ぶ', async () => await get())

    await thenStep('1 回目は失敗し、2 回目は再実行して成功し、実行は 2 回になる', () => {
      expect(failure).toEqual(new Error('first failure'))
      expect(recovered).toBe('recovered')
      expect(calls).toBe(2)
    })
  })
})
