import { isDirective, splitString } from './inline-spans.js'
import type { Segment } from './scan.js'

const ORIGIN = { line: 1, column: 0 }

// コメントの本文を、検査を無効・有効にする HTML コメントと、その前後の文章に分ける。
// バッククォートの中に記載した HTML コメントは、ほかのコメントと同じく文字として扱う。
export function commentSegments(text: string, comment: Segment): readonly Segment[] {
  const raw = text.slice(comment.start, comment.end)
  const pieces = splitString({ type: 'Str', value: raw, raw, range: [comment.start, comment.end], loc: { start: ORIGIN, end: ORIGIN } })
  const segments: Segment[] = []
  let cursor = comment.start
  for (const piece of pieces) {
    if (!(piece.type === 'Html' && isDirective(piece.raw))) {
      continue
    }

    const [start, end] = piece.range
    segments.push({ ...comment, start: cursor, end: start }, { start, end, isDirective: true })
    cursor = end
  }
  return [...segments, { ...comment, start: cursor }].filter(segment => segment.start < segment.end)
}
