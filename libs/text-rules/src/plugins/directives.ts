import type { Segment } from './scan.js'

// 検査を無効・有効にする HTML コメント（`<!-- textlint-disable -->`）を、コメントの本文から見つける。

const HTML_COMMENT = /<!--[\s\S]*?-->/g
const DIRECTIVE = /textlint-(?:disable|enable)/

export function isDirective(html: string): boolean {
  return html.startsWith('<!--') && DIRECTIVE.test(html)
}

// コメントの本文を、指示のコメントと、その前後の文章に分ける。
export function commentSegments(text: string, comment: Segment): readonly Segment[] {
  const body = text.slice(comment.start, comment.end)
  const segments: Segment[] = []
  let cursor = comment.start
  for (const match of body.matchAll(HTML_COMMENT)) {
    if (!isDirective(match[0])) {
      continue
    }
    const start = comment.start + match.index
    const end = start + match[0].length
    segments.push({ ...comment, start: cursor, end: start }, { start, end, isDirective: true })
    cursor = end
  }
  return [...segments, { ...comment, start: cursor }].filter(segment => segment.start < segment.end)
}
