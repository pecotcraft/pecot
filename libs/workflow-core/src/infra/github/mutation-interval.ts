// 変更の要求の間隔。1 つのインスタンスを、複数のクライアントと gh の実行で共有できる。
import { setTimeout as delay } from 'node:timers/promises'

// GitHub の公式の文書の推奨値（Rate limits and query limits for the GraphQL API）
const MUTATION_INTERVAL_MILLISECONDS = 1000

/**
変更の要求の間隔を 1 秒以上にする。要求を 1 件ずつ送信する呼び出し側だけが使用する
*/
export class MutationInterval {
  private lastCompletedAt: number | undefined

  private async wait(): Promise<void> {
    if (this.lastCompletedAt === undefined) return
    const remaining = Math.ceil(this.lastCompletedAt + MUTATION_INTERVAL_MILLISECONDS - performance.now())
    if (remaining > 0) await delay(remaining)
  }

  /**
  前の変更の要求の完了から 1 秒が経過するまで待ち、send を実行する。send が失敗しても、完了の時刻を記録する
  */
  async run<Result>(send: () => Promise<Result>): Promise<Result> {
    await this.wait()
    try {
      return await send()
    }
    finally {
      this.lastCompletedAt = performance.now()
    }
  }
}
