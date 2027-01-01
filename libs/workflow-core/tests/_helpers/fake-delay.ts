// 待機のテストダブル。待たずに、待機の時間だけ performance.now の時刻を進める。vi.mock で node:timers/promises と置き換える。
import { afterEach, beforeEach, vi } from 'vitest'

export const clock = { now: 0 }

export const delay = vi.fn<(milliseconds: number, value?: unknown, options?: Readonly<{ signal?: Readonly<AbortSignal> | undefined }>) => Promise<void>>(async (milliseconds, _value, options) => {
  options?.signal?.throwIfAborted()
  await Promise.resolve()
  clock.now += milliseconds
})
export { delay as setTimeout }

/**
テストごとに、時刻を 0 に戻し、performance.now を clock の時刻を返すテストダブルに替える
*/
export function useFakeDelay(): void {
  let now: { readonly mockRestore: () => void } | undefined
  beforeEach(() => {
    delay.mockClear()
    clock.now = 0
    now = vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
  })
  afterEach(() => {
    now?.mockRestore()
  })
}

/**
次の待機のタイマーを、指定した時間より milliseconds だけ早く完了させる
*/
export function completeNextDelayEarly(milliseconds: number): void {
  delay.mockImplementationOnce(async (requested) => {
    await Promise.resolve()
    clock.now += requested - milliseconds
  })
}

/**
タイマーに指定された時間（ミリ秒）を、順に返す
*/
export function waits(): number[] {
  return delay.mock.calls.map(([milliseconds]) => milliseconds)
}
