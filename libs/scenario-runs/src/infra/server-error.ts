const SERVER_ERROR = /\bHTTP 5\d\d\b|https?:\/\/\S+: 5\d\d\b|\b5\d\d (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/u
const WAITS_MS: readonly number[] = [2000, 5000]

function textOf(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error)
  const stderr = 'stderr' in error && typeof error.stderr === 'string' ? error.stderr : ''
  const message = error instanceof Error ? error.message : ''
  return `${message}\n${stderr}`
}

/**
GitHub が 5xx を返した失敗か。gh の「(HTTP 502)」と、github-mcp-server（go-github）の「<URL>: 502」を読む
*/
export function isServerError(error: unknown): boolean {
  return SERVER_ERROR.test(textOf(error))
}

function sleepSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

/**
GitHub の 5xx で失敗したら、待ってから呼び直す。呼び直すのは waits の数まで。ほかの失敗はそのまま投げる
*/
export async function retryOnServerError<T>(run: () => Promise<T>, sleep: (milliseconds: number) => Promise<void> = async milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)), waits: readonly number[] = WAITS_MS): Promise<T> {
  for (const wait of waits) {
    try {
      return await run()
    }
    catch (error) {
      if (!isServerError(error)) throw error
      await sleep(wait)
    }
  }
  return run()
}

/**
retryOnServerError の同期版。execFileSync で gh を呼ぶ step が使う
*/
export function retryOnServerErrorSync<T>(run: () => T, sleep: (milliseconds: number) => void = sleepSync, waits: readonly number[] = WAITS_MS): T {
  for (const wait of waits) {
    try {
      return run()
    }
    catch (error) {
      if (!isServerError(error)) throw error
      sleep(wait)
    }
  }
  return run()
}
