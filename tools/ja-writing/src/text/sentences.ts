// 段落・見出し・表のセルの文字列を文に分け、文ごとに、ノードの中での元の位置を返す。
// 文字列にするのは textlint-util-to-string、文に分けるのは sentence-splitter（どちらも textlint の日本語の規則が共通に使う）。
import type { TxtNode, TxtParentNode } from '@textlint/ast-node-types'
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

// インラインコードの、ノードの raw の中での範囲
function codeRanges(node: Readonly<TxtNode>, base: number): (readonly [number, number])[] {
  if (node.type === 'Code') return [[node.range[0] - base, node.range[1] - base]]
  return 'children' in node && Array.isArray(node.children) ? node.children.flatMap((child: TxtNode) => codeRanges(child, base)) : []
}

export function sentencesOf(node: Readonly<TxtParentNode>): Sentence[] {
  // StringSource の maskValue は、表のセルで元の位置を誤るため、文字列にした後でインラインコードを埋める
  const source = new StringSource(node)
  const plain = source.toString()
  const codes = codeRanges(node, node.range[0])
  const chars: string[] = []
  const positions: (number | undefined)[] = []
  // 埋めた文字の位置は、元の位置の順にバッククォートから数える
  const codeEnds: (number | undefined)[] = []
  let current: { readonly code: readonly [number, number], count: number } | undefined
  for (let index = 0; index < plain.length; index++) {
    const original = source.originalIndexFromIndex(index)
    const code = original === undefined ? undefined : codes.find(([start, end]) => original >= start && original < end)
    if (code === undefined) {
      current = undefined
      chars.push(plain.charAt(index))
      positions.push(original)
      codeEnds.push(undefined)
      continue
    }
    if (current?.code !== code) current = { code, count: 0 }
    chars.push(CODE_MASK)
    positions.push(code[0] + current.count++)
    codeEnds.push(code[1])
  }
  const text = chars.join('')
  const sentences: Sentence[] = []
  for (const part of split(text)) {
    if (part.type !== SentenceSplitterSyntax.Sentence) continue
    const [start, end] = part.range
    const originalEnd = codeEnds.at(end - 1) ?? source.originalIndexFromIndex(end, true)
    const origins: number[] = []
    for (let index = start; index < end; index++) origins.push(positions.at(index) ?? origins.at(-1) ?? 0)
    const [originalStart] = origins
    if (originalStart === undefined || originalEnd === undefined) continue
    sentences.push({ text: text.slice(start, end), range: [originalStart, originalEnd], origins })
  }
  return sentences
}
