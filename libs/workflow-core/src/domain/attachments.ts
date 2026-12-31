// PR に添付するファイルの条件と、本文にある手元のファイルの参照の判定。gh pr edit --attach と同じ規則にする
import path from 'node:path'

import { micromark } from 'micromark'

const IMAGE_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']
const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set(['.mp4', '.mov', '.webm'])
const MEGABYTE = 1024 * 1024
const IMAGE_LIMIT_MEGABYTES = 10
const VIDEO_LIMIT_MEGABYTES = 100

/**
gh pr edit --attach が受ける拡張子
*/
const ATTACH_EXTENSIONS: readonly string[] = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]

/**
gh pr edit --attach が 1 回に受ける数の上限
*/
export const ATTACH_LIMIT = 50

/**
一時ブランチに入れるファイルの名前
*/
const OPS_FILE_NAME = /^[\w.-]+$/u

/**
ファイルの名前が一時ブランチで使えないときの理由。使えれば undefined
*/
export function opsFileNameProblem(name: string): string | undefined {
  return OPS_FILE_NAME.test(name) ? undefined : `${name} has a name other than letters, digits, _, . and -`
}

/**
名前だけで決まる、添付できない理由。添付できれば undefined
*/
export function attachNameProblem(name: string): string | undefined {
  const problem = opsFileNameProblem(name)
  if (problem !== undefined) return problem
  return ATTACH_EXTENSIONS.includes(path.extname(name).toLowerCase()) ? undefined : `${name} is not one of ${ATTACH_EXTENSIONS.join(', ')}`
}

/**
大きさで決まる、添付できない理由。添付できれば undefined
*/
export function attachSizeProblem(name: string, bytes: number): string | undefined {
  if (bytes === 0) return `${name} is empty`
  const isVideo = VIDEO_EXTENSIONS.has(path.extname(name).toLowerCase())
  const limit = isVideo ? VIDEO_LIMIT_MEGABYTES : IMAGE_LIMIT_MEGABYTES
  return bytes > limit * MEGABYTE ? `${name} is larger than ${String(limit)} MB, the limit for ${isVideo ? 'videos' : 'images'}` : undefined
}

function decoded(destination: string): string {
  try {
    return decodeURIComponent(destination)
  }
  catch {
    return destination
  }
}

// micromark は、リンクと画像の宛先だけを属性にする。本文の生の HTML とコードの中の `"` は `&quot;` になる
const DESTINATION = / (?:href|src)="([^"]*)"/gu

/**
本文のリンクと画像の宛先のうち、names のファイルを指すもの。コードの中・生の HTML・使われていない参照の定義は数えない
*/
export function referencedFiles(body: string, names: readonly string[]): readonly string[] {
  const destinations = new Set(Array.from(micromark(body).matchAll(DESTINATION), match => path.posix.normalize(decoded(match[1] ?? ''))))
  return names.filter(name => destinations.has(name))
}
