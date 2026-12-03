// 段落・見出し・表のセルの文字列を文に分け、文ごとに、ノードの中での元の位置を返す。
// 文字列にするのは textlint-util-to-string、文に分けるのは sentence-splitter（どちらも textlint の日本語の規則が共通に使う）。
import type { TxtParentNode } from '@textlint/ast-node-types'
import { split, SentenceSplitterSyntax } from 'sentence-splitter'
import { StringSource } from 'textlint-util-to-string'

// インラインコードは、文字数を変えずにこの文字で埋める。解析器は 1 つの名詞として読む。
export const CODE_MASK = 'Ｘ'

export interface Sentence {
  // ノードの文字列（インラインコードを埋めたもの）から取った文
  readonly text: string
  // ノードの raw の中での、文の始まりと終わりの位置
  readonly range: readonly [number, number]
  // text の各 UTF-16 単位の、ノードの raw の中での位置
  readonly origins: readonly number[]
}

export function sentencesOf(node: Readonly<TxtParentNode>): Sentence[] {
  const source = new StringSource(node, {
    replacer: ({ node: child, maskValue }) => (child.type === 'Code' ? maskValue(CODE_MASK) : undefined),
  })
  const text = source.toString()
  const sentences: Sentence[] = []
  for (const part of split(text)) {
    if (part.type !== SentenceSplitterSyntax.Sentence) continue
    const [start, end] = part.range
    const originalEnd = source.originalIndexFromIndex(end, true)
    const origins: number[] = []
    for (let index = start; index < end; index++) origins.push(source.originalIndexFromIndex(index) ?? origins.at(-1) ?? 0)
    const [originalStart] = origins
    if (originalStart === undefined || originalEnd === undefined) continue
    sentences.push({ text: text.slice(start, end), range: [originalStart, originalEnd], origins })
  }
  return sentences
}
