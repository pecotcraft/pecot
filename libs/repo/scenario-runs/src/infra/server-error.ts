// GitHub の 5xx と、gh の「本文を最後まで読めない」「接続できない」の文と、GraphQL の処理の失敗の文。
// item_not_in_project は、ボードに Issue のカードが無いと、公式の MCP サーバが返す。
// カードをボードに追加した直後は、カードがあっても返ることがあるので、再送する
const SERVER_ERRORS: readonly RegExp[] = [
  /\bHTTP 5\d\d\b|https?:\/\/\S+: 5\d\d\b|\b5\d\d (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout)\b/u,
  /unexpected end of JSON input|unexpected EOF/u,
  /error connecting to |\b(?:Get|Post|Put|Patch|Delete) "https:\/\/(?:api|uploads)\.github\.com\/[^"]*": /u,
  /Something went wrong while executing your query/u,
  /"error":"item_not_in_project"/u,
]
/**
呼び直しの前に待つ時間（ミリ秒）
*/
export const WAITS_MS: readonly number[] = [2000, 5000]

/**
要求の完了を確認した結果。value は、要求が成功したときに返す値
*/
export interface Completed<T> {
  readonly value: T
}

/**
失敗のメッセージと標準エラー出力
*/
export function failureText(error: unknown): string {
  if (typeof error !== 'object' || error === null) return String(error)
  const stderr = 'stderr' in error && (typeof error.stderr === 'string' || Buffer.isBuffer(error.stderr)) ? error.stderr.toString() : ''
  const message = error instanceof Error ? error.message : ''
  return `${message}\n${stderr}`
}

/**
GitHub の一時的なエラーか。gh の「(HTTP 502)」と、github-mcp-server（go-github）の「<URL>: 502」を読む。
gh が本文を最後まで読めない失敗と、接続の失敗と、GraphQL の処理の失敗も含める。
公式の MCP サーバの item_not_in_project も、カードを追加した直後に返ることがあるので含める
*/
export function isServerError(error: unknown): boolean {
  const text = failureText(error)
  return SERVER_ERRORS.some(pattern => pattern.test(text))
}

/**
スレッドを止めて待つ
*/
export function sleepSync(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds)
}

// 失敗の後に待つ時間。呼び直さない失敗なら undefined
function waitAfter(error: unknown, attempt: number, waits: readonly number[]): number | undefined {
  return isServerError(error) ? waits.at(attempt) : undefined
}

// 前からあるものを完了と判定しないよう、最初の要求の一時的でない失敗では確認しない
function canBeCompleted(error: unknown, attempt: number): boolean {
  return attempt > 0 || isServerError(error)
}

// 確認の失敗は、完了していないと判定する。元の要求の失敗を投げるため
function confirm<T>(completed: (() => Completed<T> | undefined) | undefined): Completed<T> | undefined {
  try {
    return completed?.()
  }
  catch {
    return undefined
  }
}

/**
GitHub の一時的なエラーで失敗したら、待ってから呼び直す。呼び直すのは waits の数まで。ほかの失敗はそのまま投げる。
completed は、エラーを返した要求が完了しているかを確認する。完了していれば、呼び直さずにその値を返す
*/
export async function retryOnServerError<T>(run: () => Promise<T>, sleep: (milliseconds: number) => Promise<void> = async milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)), waits: readonly number[] = WAITS_MS, completed?: () => Completed<T> | undefined): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run()
    }
    catch (error) {
      const found = canBeCompleted(error, attempt) ? confirm(completed) : undefined
      if (found !== undefined) return found.value
      const wait = waitAfter(error, attempt, waits)
      if (wait === undefined) throw error
      await sleep(wait)
      const late = confirm(completed)
      if (late !== undefined) return late.value
    }
  }
}

/**
retryOnServerError の同期版。spawnSync で gh を呼ぶ step が使う
*/
export function retryOnServerErrorSync<T>(run: () => T, sleep: (milliseconds: number) => void = sleepSync, waits: readonly number[] = WAITS_MS, completed?: () => Completed<T> | undefined): T {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return run()
    }
    catch (error) {
      const found = canBeCompleted(error, attempt) ? confirm(completed) : undefined
      if (found !== undefined) return found.value
      const wait = waitAfter(error, attempt, waits)
      if (wait === undefined) throw error
      sleep(wait)
      const late = confirm(completed)
      if (late !== undefined) return late.value
    }
  }
}
