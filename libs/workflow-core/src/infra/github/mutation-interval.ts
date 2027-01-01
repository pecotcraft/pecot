// 変更の要求の間隔。1 つのインスタンスを、複数のクライアントと gh の実行で共有できる。
import { setTimeout as delay } from 'node:timers/promises'

// GitHub の公式の文書の推奨値（Rate limits and query limits for the GraphQL API）
const MUTATION_INTERVAL_MILLISECONDS = 1000

/**
startedAt（performance.now のミリ秒）から milliseconds が経過するまで待つ。setTimeout は指定した時間より早く完了することがあるので、経過した時間を確認し、不足すればもう一度待つ。
signal を取り消すと、AbortError をスローする
*/
export async function waitSince(startedAt: number, milliseconds: number, signal?: Readonly<AbortSignal>): Promise<void> {
  const remaining = (): number => milliseconds - (performance.now() - startedAt)
  for (let rest = remaining(); rest > 0; rest = remaining()) await delay(Math.ceil(rest), undefined, { signal })
}

/**
変更の要求を 1 件ずつ実行し、間隔を 1 秒以上にする
*/
export class MutationInterval {
  private lastCompletedAt: number | undefined
  private last: Promise<void> = Promise.resolve()

  private async wait(): Promise<void> {
    if (this.lastCompletedAt !== undefined) await waitSince(this.lastCompletedAt, MUTATION_INTERVAL_MILLISECONDS)
  }

  /**
  前の変更の要求の完了から 1 秒が経過するまで待ち、send を実行する。send が失敗しても、完了の時刻を記録する
  */
  async run<Result>(send: () => Promise<Result>): Promise<Result> {
    const previous = this.last
    const { promise, resolve } = Promise.withResolvers<undefined>()
    this.last = promise
    await previous
    try {
      await this.wait()
      return await send()
    }
    finally {
      this.lastCompletedAt = performance.now()
      resolve(undefined)
    }
  }
}
