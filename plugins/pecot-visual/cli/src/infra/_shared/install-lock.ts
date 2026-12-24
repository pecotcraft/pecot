// インストールを 1 つずつ実行するためのロック。flock(1) の無い macOS でも動く。
// 保持している間は proper-lockfile がロックの時刻を更新し、更新が止まったロックは、次のプロセスが引き継ぐ。

import { setTimeout as delay } from 'node:timers/promises'

import { lock } from 'proper-lockfile'

const RETRY_INTERVAL_MS = 1000

/**
更新が止まったロックを、異常終了したプロセスのものとみなすまでの時間 (ms)。
*/
const STALE_MS = 30_000

function isHeldByOther(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ELOCKED'
}

/**
directory のロックを取得してから run を実行する。ほかのプロセスが保持している間は、終わるまで待つ。
待つ間に signal が中断されたら、run を実行せずに AbortError を投げる。
*/
export async function withInstallLock<Result>(
  directory: string,
  run: () => Promise<Result>,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変
  signal?: AbortSignal,
  retryIntervalMs: number = RETRY_INTERVAL_MS,
): Promise<Result> {
  let release: (() => Promise<void>) | undefined
  const state = { isCompromised: false }
  while (release === undefined) {
    signal?.throwIfAborted()
    try {
      release = await lock(directory, {
        stale: STALE_MS,
        // 既定の処理は例外を投げて MCP サーバを止める。スリープからの復帰などで失っても、実行中の処理は続ける。
        onCompromised: () => {
          state.isCompromised = true
        },
      })
    }
    catch (error: unknown) {
      if (!isHeldByOther(error)) throw error
      await delay(retryIntervalMs, undefined, signal === undefined ? {} : { signal })
    }
  }
  try {
    return await run()
  }
  finally {
    if (!state.isCompromised) await release()
  }
}
