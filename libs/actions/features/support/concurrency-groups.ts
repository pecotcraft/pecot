// GitHub Actions の concurrency のテストダブル。同じ group の job を 1 件ずつ実行する
import type { JobConcurrency } from './workflow-file.js'

const MAX_WAITING = 100

interface Group {
  // 待機中の job に、実行の開始か取り消しを伝える処理。先頭が最も古い
  readonly waiting: ((isStarted: boolean) => void)[]
}

export class ConcurrencyGroups {
  readonly #groups = new Map<string, Group>()

  /**
  実行中の job の件数
  */
  get running(): number {
    return this.#groups.size
  }

  /**
  待機中の job の件数
  */
  get waiting(): number {
    let count = 0
    for (const { waiting } of this.#groups.values()) count += waiting.length
    return count
  }

  /**
  group の job の実行を開始できるまで待つ。待機中に取り消されると false を返す
  */
  async enter(name: string, { cancelsInProgress, queue }: JobConcurrency): Promise<boolean> {
    const group = this.#groups.get(name)
    if (group === undefined) {
      this.#groups.set(name, { waiting: [] })
      return true
    }
    if (cancelsInProgress) throw new Error('runner のテストダブルは、実行中の job の取り消しに対応していません')
    if (queue === 'max' && group.waiting.length >= MAX_WAITING) throw new Error(`runner のテストダブルは、${String(MAX_WAITING)} 件を超える待機に対応していません`)
    if (queue === 'single') for (const settle of group.waiting.splice(0)) settle(false)
    return await new Promise((resolve) => {
      group.waiting.push(resolve)
    })
  }

  /**
  job の実行を終了し、最も古い待機中の job の実行を開始する
  */
  leave(name: string): void {
    const next = this.#groups.get(name)?.waiting.shift()
    if (next === undefined) this.#groups.delete(name)
    else next(true)
  }
}
