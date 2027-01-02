/**
@module-tag component
*/
import { describe, expect, it, vi } from 'vitest'

import { createBoundedExecutor } from '../executor.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, thenStep, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PT-ALL-SCALE')

describe('createBoundedExecutor', () => {
  it('同時に実行できる上限まで並行して実行し、超えた分は先に始めた処理の完了を待つので、5 件を投入すると 4 件だけが開始する', async () => {
    await explains('同時に実行する数を制限する `createBoundedExecutor` のテストです。上限を 4 にして 5 件を投入した場合に、4 件だけが同時に開始し、同時に実行した最大の数が 4 であることを確認します。')
    const executor = await givenStep('同時に実行できる上限が 4 の実行器がある', () => Promise.resolve(createBoundedExecutor(4)))
    const gates: PromiseWithResolvers<void>[] = Array.from({ length: 5 }, () => Promise.withResolvers())
    let started = 0
    let running = 0
    let peak = 0

    const runs = await whenStep('完了を待つ 5 件の処理を実行器に投入する', () => {
      return Promise.resolve(gates.map(async (item) => {
        return executor.run(async () => {
          started += 1
          running += 1
          peak = Math.max(peak, running)
          await item.promise
          running -= 1
        })
      }))
    })

    await thenStep('4 件だけが開始し、同時に実行した最大の数が 4 になる', async () => {
      // 5 件目は枠が空くまで開始しない（経過時間ではなく開始件数で判定する）。
      await vi.waitFor(() => {
        expect(started).toBe(4)
      })
      expect(peak).toBe(4)
      for (const item of gates) item.resolve()
      await Promise.all(runs)
      expect(running).toBe(0)
    })
  })

  it('同時に実行できる上限まで並行して実行し、超えた分は先に始めた処理の完了を待つので、1 件が完了すると 5 件目が開始する', async () => {
    await explains('同時に実行する数を制限する `createBoundedExecutor` のテストです。上限を 4 にして 5 件を投入し、1 件が完了した場合に、5 件目が開始し、同時に実行した最大の数が 4 のままであることを確認します。')
    const executor = createBoundedExecutor(4)
    const gates: PromiseWithResolvers<void>[] = Array.from({ length: 5 }, () => Promise.withResolvers())
    let started = 0
    let running = 0
    let peak = 0

    const runs = await givenStep('上限 4 の実行器に 5 件を投入し、4 件が開始している', async () => {
      const submitted = gates.map(async (item) => {
        return executor.run(async () => {
          started += 1
          running += 1
          peak = Math.max(peak, running)
          await item.promise
          running -= 1
        })
      })
      await vi.waitFor(() => {
        expect(started).toBe(4)
      })
      return submitted
    })

    whenStepSync('1 件目を完了させる', () => {
      gates[0]?.resolve()
    })

    await thenStep('5 件目が開始し、同時に実行した最大の数は 4 を超えない', async () => {
      await vi.waitFor(() => {
        expect(started).toBe(5)
      })
      for (const item of gates) item.resolve()
      await Promise.all(runs)
      expect(running).toBe(0)
      expect(peak).toBe(4)
    })
  })

  it('上限を 1 にしたときは、投入した順に実行する', async () => {
    await explains('同時に実行する数を制限する `createBoundedExecutor` のテストです。上限を 1 にして 3 件を順に投入した場合に、実行の順序が投入した順序と一致することを確認します。')
    const executor = await givenStep('同時に実行できる上限が 1 の実行器がある', () => Promise.resolve(createBoundedExecutor(1)))
    const order: number[] = []

    await whenStep('3 件の処理を順に投入する', async () => {
      await Promise.all([1, 2, 3].map(async (index) => {
        return executor.run(() => {
          order.push(index)
          return Promise.resolve()
        })
      }))
    })

    await thenStep('実行の順序が投入した順序と一致する', () => {
      expect(order).toEqual([1, 2, 3])
    })
  })

  it('処理が失敗したときは、その失敗を呼び出し元へ伝える', async () => {
    await explains('同時に実行する数を制限する `createBoundedExecutor` のテストです。拒否される処理を実行した場合に、`run` の結果が同じエラーで拒否されることを確認します。')
    const executor = await givenStep('同時に実行できる上限が 2 の実行器がある', () => Promise.resolve(createBoundedExecutor(2)))
    const [outcome] = await whenStep('拒否される処理を実行する', async () => Promise.allSettled([executor.run(() => Promise.reject(new Error('失敗')))]))

    await thenStep('同じエラーで拒否される', () => {
      expect(outcome).toEqual({ status: 'rejected', reason: new Error('失敗') })
    })
  })

  it('処理が失敗しても、後続の処理は実行される', async () => {
    await explains('同時に実行する数を制限する `createBoundedExecutor` のテストです。上限を 1 にして、失敗する処理の後に成功する処理を実行した場合に、後続の処理が実行されて値を返し、実行枠が解放されることを確認します。')
    const executor = await givenStep('同時に実行できる上限が 1 の実行器で、失敗する処理を 1 回実行している', async () => {
      const created = createBoundedExecutor(1)
      await expect(created.run(() => Promise.reject(new Error('失敗')))).rejects.toThrow('失敗')
      return created
    })
    const [outcome] = await whenStep('成功する後続の処理を実行する', async () => Promise.allSettled([executor.run(() => Promise.resolve('ok'))]))

    await thenStep('後続の処理が実行されて値を返す', () => {
      expect(outcome).toEqual({ status: 'fulfilled', value: 'ok' })
    })
  })

  it('処理の戻り値は、そのまま呼び出し元へ返す', async () => {
    await explains('同時に実行する数を制限する `createBoundedExecutor` のテストです。`42` を返す処理を実行した場合に、`run` の結果が `42` になることを確認します。')
    const executor = await givenStep('同時に実行できる上限が 2 の実行器がある', () => Promise.resolve(createBoundedExecutor(2)))
    const [outcome] = await whenStep('42 を返す処理を実行する', async () => Promise.allSettled([executor.run(() => Promise.resolve(42))]))

    await thenStep('処理の戻り値の 42 をそのまま返す', () => {
      expect(outcome).toEqual({ status: 'fulfilled', value: 42 })
    })
  })
})
