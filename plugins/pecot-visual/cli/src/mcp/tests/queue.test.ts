/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { ReentrantEnqueueError, createExecutionQueue } from '../queue.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'

testFeature('PV-MCP-COMMON')

/**
setTimeout ベースの遅延。task の実行区間を意図的に重ねるために使う。
*/
async function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

describe('createExecutionQueue', () => {
  it('到着順に実行する', async () => {
    await explains('実行キュー `createExecutionQueue` に複数のタスクを追加した場合のテストです。先に追加したタスクの処理に時間がかかっても、追加した順に実行され、結果も追加した順に返ることを確認します。')
    const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())
    const order: string[] = []

    // 先に入れたものほど長く待たせても順序が入れ替わらないことを見る。
    const results = await whenStep('先に入れたものほど遅いタスクを 3 つ追加する', async () => {
      const first = queue.enqueue(async () => {
        await delay(20)
        order.push('first')
        return 'a'
      })
      const second = queue.enqueue(() => {
        order.push('second')
        return Promise.resolve('b')
      })
      const third = queue.enqueue(() => {
        order.push('third')
        return Promise.resolve('c')
      })
      return await Promise.all([first, second, third])
    })

    thenStepSync('結果と実行の順が追加した順になる', () => {
      expect(results).toEqual(['a', 'b', 'c'])
      expect(order).toEqual(['first', 'second', 'third'])
    })
  })

  it('同時に実行されるタスクは 1 件以下に保たれる', async () => {
    await explains('実行キューに 5 つのタスクを追加した場合のテストです。同時に実行されるタスクの最大数が 1 で、すべての完了後は実行中のタスクがないことを確認します。')
    const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())
    const counts = { running: 0, peak: 0 }

    await whenStep('5 つのタスクを追加して完了を待つ', async () => {
      const tasks = Array.from({ length: 5 }, (_unused, index) => queue.enqueue(async () => {
        counts.running += 1
        counts.peak = Math.max(counts.peak, counts.running)
        await delay(index % 2 === 0 ? 5 : 0)
        counts.running -= 1
        return index
      }))
      await Promise.all(tasks)
    })

    thenStepSync('同時実行の最大数が 1 で、完了後に実行中が無い', () => {
      expect(counts.peak).toBe(1)
      expect(counts.running).toBe(0)
    })
  })

  it('タスクが失敗した場合は、呼び出し元に失敗を伝え、後続のタスクは続けて処理する', async () => {
    await explains('先に追加したタスクが失敗する場合のテストです。失敗したタスクの呼び出し元には例外が伝わり、後続のタスクは正常に実行されて結果を返すことを確認します。')
    const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())
    const order: string[] = []

    const outcome = await whenStep('失敗するタスクと後続のタスクを追加する', async () => {
      const failing = queue.enqueue(async () => {
        await delay(5)
        order.push('failing')
        throw new Error('boom')
      })
      const following = queue.enqueue(() => {
        order.push('following')
        return Promise.resolve('ok')
      })
      return { failure: await rejectionOf(failing), followed: await following }
    })

    thenStepSync('失敗が呼び出し元に伝わり、後続が結果を返し、順に実行される', () => {
      expect(outcome.failure).toEqual(new Error('boom'))
      expect(outcome.followed).toBe('ok')
      expect(order).toEqual(['failing', 'following'])
    })
  })

  it('タスクが失敗した後に追加したタスクも実行される', async () => {
    await explains('タスクの失敗が完了した後に、新しいタスクを追加した場合のテストです。追加したタスクが実行され、結果を返すことを確認します。')
    const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())

    const outcome = await whenStep('失敗するタスクの後に新しいタスクを追加する', async () => {
      const failure = await rejectionOf(queue.enqueue(() => Promise.reject(new Error('first-boom'))))
      const next = await queue.enqueue(() => Promise.resolve(42))
      return { failure, next }
    })

    thenStepSync('失敗が伝わり、追加したタスクが結果を返す', () => {
      expect(outcome.failure).toEqual(new Error('first-boom'))
      expect(outcome.next).toBe(42)
    })
  })

  it('タスクが Promise を返す前に例外を発生させても、実行の順番待ちは解除される', async () => {
    await explains('タスクが Promise を返す前に、同期的に例外を発生させた場合のテストです。そのタスクは失敗として扱われ、続けて追加したタスクが実行されて結果を返すことを確認します。')
    const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())

    const outcome = await whenStep('同期的に例外を発生させるタスクと後続のタスクを追加する', async () => {
      const failing = queue.enqueue(() => {
        throw new Error('sync-boom')
      })

      // 後続が動く = finally で gate が解放されている。gate が抜けていれば
      // following は永久 pending になり、この test は timeout で落ちる。
      const following = queue.enqueue(() => Promise.resolve('after-sync-throw'))
      return { failure: await rejectionOf(failing), followed: await following }
    })

    thenStepSync('失敗が伝わり、後続が結果を返す', () => {
      expect(outcome.failure).toEqual(new Error('sync-boom'))
      expect(outcome.followed).toBe('after-sync-throw')
    })
  })

  describe('再入禁止', () => {
    it('実行中のタスクからタスクを追加すると、待たずに ReentrantEnqueueError で失敗する', async () => {
      await explains('実行中のタスクの中から、同じキューにタスクを追加した場合のテストです。キュー自身の完了を待つことなく、`ReentrantEnqueueError` の例外が発生することを確認します。')
      const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())

      // 再入を許すとキューが自分自身の完了を待ってデッドロックする。
      // 「待たずに throw」を pin するため、test 自体の timeout ではなく戻り値で判定する。
      const rejected = await whenStep('実行中のタスクの中からタスクを追加する', async () => await rejectionOf(queue.enqueue(async () => {
        await delay(1)
        return queue.enqueue(() => Promise.resolve('inner'))
      })))

      thenStepSync('ReentrantEnqueueError で失敗する', () => {
        expect(rejected).toBeInstanceOf(ReentrantEnqueueError)
      })
    })

    it('実行中のタスクからの追加に失敗しても、その後に追加したタスクは実行される', async () => {
      await explains('実行中のタスクからの追加が `ReentrantEnqueueError` で失敗した場合のテストです。その後に追加したタスクが実行され、結果を返すことを確認します。')
      const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())

      const rejected = await whenStep('実行中のタスクの中からタスクを追加する', async () => await rejectionOf(queue.enqueue(() => queue.enqueue(() => Promise.resolve('inner')))))
      const next = await whenStep('失敗の後に新しいタスクを追加する', async () => await queue.enqueue(() => Promise.resolve('ok')))

      thenStepSync('再入が失敗し、その後のタスクが結果を返す', () => {
        expect(rejected).toBeInstanceOf(ReentrantEnqueueError)
        expect(next).toBe('ok')
      })
    })

    it('タスクの完了後に、同じ呼び出し元からタスクを追加しても、再入とは扱わない', async () => {
      await explains('タスクの完了を待ってから、同じ呼び出し元が次のタスクを追加した場合のテストです。例外が発生せず、2 つのタスクがそれぞれ結果を返すことを確認します。')
      const queue = givenStepSync('空の実行キューがある', () => createExecutionQueue())

      const first = await whenStep('1 つ目のタスクを追加して完了を待つ', async () => await queue.enqueue(() => Promise.resolve('first')))
      const second = await whenStep('完了後に 2 つ目のタスクを追加する', async () => await queue.enqueue(() => Promise.resolve('second')))

      thenStepSync('どちらのタスクも結果を返す', () => {
        expect(first).toBe('first')
        expect(second).toBe('second')
      })
    })
  })
})
