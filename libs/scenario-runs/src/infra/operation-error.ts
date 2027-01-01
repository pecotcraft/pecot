// pecot-github-ops.yml の操作が返すエラーの判定と、操作を呼び出すツールの再実行
import { isServerError } from './server-error.js'

/**
操作を再実行する回数の上限
*/
export const MAX_RERUNS = 2

// github-ops の「GitHub API error: 502」「Server error '502 …'」と、接続の失敗の文
const TEMPORARY = /GitHub API error: 5\d\d\b|Server error '5\d\d |\btimed out\b|\[Errno -?\d+\]|other side closed/u

/**
操作のエラーの文が、GitHub の一時的なエラーか
*/
export function isTemporaryOperationError(message: string): boolean {
  return TEMPORARY.test(message) || isServerError(new Error(message))
}

/**
MCP ツールの結果の、エラーの文。成功の結果なら undefined
*/
export function toolErrorOf(result: { readonly isError?: boolean | undefined, readonly content?: readonly { readonly text?: unknown }[] | undefined }): string | undefined {
  return result.isError === true ? (result.content ?? []).map(({ text }) => typeof text === 'string' ? text : '').join('\n') : undefined
}

/**
errorOf の返す文が GitHub の一時的なエラーなら、もう一度呼び出す。呼び出し直すのは 2 回まで。
limit は、すべての呼び出しの合計の上限（ミリ秒）。call には、残りの時間を渡す
*/
export async function repeatOnTemporaryError<T>(call: (timeout: number) => Promise<T>, errorOf: (result: T) => string | undefined, limit: number, now: () => number = Date.now): Promise<T> {
  const deadline = now() + limit
  for (let reruns = 0; ; reruns += 1) {
    const result = await call(deadline - now())
    const error = errorOf(result)
    if (error === undefined || reruns === MAX_RERUNS || !isTemporaryOperationError(error) || now() >= deadline) return result
  }
}
