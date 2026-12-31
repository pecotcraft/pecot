import type { TextlintRuleContext, TextlintRuleModule, TextlintRuleReporter } from '@textlint/types'

type GetSource = TextlintRuleContext['getSource']
type SourceNode = NonNullable<Parameters<GetSource>[0]>

interface Range {
  readonly start: number
  readonly end: number
}

// eslint-disable-next-line security/detect-unsafe-regex -- 選択肢の先頭の文字が重ならず、`<` で止まるので、バックトラックは増えない
const COMMENT_OR_TAG = /<!--(?:-?>|[\s\S]*?(?:-->|$))|<\/?[a-z](?:"[^"]*"|'[^']*'|[^"'<>])*>/gi

// html の中のタグとコメントの範囲。引用符の中の `>` は属性の値として読み、閉じていないコメントは html の末尾までとする。
export function tagAndCommentRangesOf(html: string): readonly Range[] {
  return html.matchAll(COMMENT_OR_TAG)
    .map(match => ({ start: match.index, end: match.index + match[0].length }))
    .toArray()
}

function hasChildren(node: SourceNode): node is SourceNode & { readonly children: readonly SourceNode[] } {
  return 'children' in node && Array.isArray(node.children)
}

function childrenOf(node: SourceNode): readonly SourceNode[] {
  return hasChildren(node) ? node.children : []
}

function maskedRangesOf(node: SourceNode, source: string, offset: number): readonly Range[] {
  return childrenOf(node).flatMap((child): readonly Range[] => {
    const start = child.range[0] - offset
    const end = child.range[1] - offset
    if (child.type === 'Code' || child.type === 'CodeBlock') {
      return [{ start, end }]
    }
    return child.type === 'Html'
      ? tagAndCommentRangesOf(source.slice(start, end)).map(range => ({ start: start + range.start, end: start + range.end }))
      : maskedRangesOf(child, source, offset)
  })
}

// 位置を保つため、空白以外を同じ長さの x に置き換える。
function masked(source: string, ranges: readonly Range[]): string {
  const pieces: string[] = []
  let cursor = 0
  for (const { start, end } of ranges) {
    pieces.push(source.slice(cursor, start), source.slice(start, end).replaceAll(/\S/g, 'x'))
    cursor = end
  }
  return [...pieces, source.slice(cursor)].join('')
}

function withMaskedReporter(reporter: TextlintRuleReporter): TextlintRuleReporter {
  return (context, options) => {
    const getSource: GetSource = (node, beforeCount, afterCount) => {
      const source = context.getSource(node, beforeCount, afterCount)
      return node === undefined ? source : masked(source, maskedRangesOf(node, source, Math.max(node.range[0] - (beforeCount ?? 0), 0)))
    }
    // context は凍結されているので、継承した context で getSource だけを置き換える。
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- Object.create の戻り値の型は any
    const inherited: TextlintRuleContext = Object.create(context, { getSource: { value: getSource } })
    return reporter(inherited, options)
  }
}

// 段落や項目の原文を読む規則に、コード・HTML のタグ・HTML のコメントの中の文字を渡さない。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- textlint の型を受け取るため
export function withMaskedSource(rule: TextlintRuleModule): TextlintRuleModule {
  return typeof rule === 'function'
    ? withMaskedReporter(rule)
    : { linter: withMaskedReporter(rule.linter), fixer: withMaskedReporter(rule.fixer) }
}
