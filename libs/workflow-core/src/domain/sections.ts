// 本文の中のコードと HTML コメントを除く処理。
// コードブロックとインラインコードは、正規表現ではなく、GitHub と同じ形（CommonMark と GFM）の解析器で見つける
import { parse, postprocess, preprocess } from 'micromark'
import { gfm } from 'micromark-extension-gfm'

const HTML_COMMENT_PATTERN = /<!--.*?-->/gsu

interface OffsetRange {
  readonly start: number
  readonly end: number
}

// コードブロックの行（`\n` で分けた行の番号）とコードスパンの字句の範囲
interface CodeRegions {
  readonly blockLines: ReadonlySet<number>
  readonly spans: readonly OffsetRange[]
}

// コードスパンの字句のうち、置き換えるもの。2 行目以降の頭の `> ` やリストの字下げは別の字句なので残る
const CODE_SPAN_TOKEN_TYPES: ReadonlySet<string> = new Set(['codeTextSequence', 'codeTextPadding', 'codeTextData'])

// offset の文字が `\n` で分けた何行目にあるか
function lineIndexAt(body: string, offset: number): number {
  let line = 0
  for (let index = body.indexOf('\n'); index !== -1 && index < offset; index = body.indexOf('\n', index + 1)) line += 1
  return line
}

// GitHub が描く形（CommonMark と GFM）で字句に分け、コードブロックとコードスパンの場所を集める
function findCodeRegions(body: string): CodeRegions {
  const events = postprocess(parse({ extensions: [gfm()] }).document().write(preprocess()(body, undefined, true)))
  const blocks: OffsetRange[] = []
  const spans: OffsetRange[] = []

  for (const [kind, token] of events) {
    if (kind !== 'enter') continue
    const range = { start: token.start.offset, end: token.end.offset }
    if (token.type === 'codeFenced' || token.type === 'codeIndented') blocks.push(range)
    else if (CODE_SPAN_TOKEN_TYPES.has(token.type)) spans.push(range)
  }

  const blockLines = new Set<number>()
  for (const { start, end } of blocks) {
    // 項目や引用が終わって閉じたブロックは、終了の位置が次の行の頭になる
    const last = lineIndexAt(body, Math.max(start, end - 1))
    for (let line = lineIndexAt(body, start); line <= last; line += 1) blockLines.add(line)
  }
  return { blockLines, spans }
}

// 消した文字の代わりに置く記号。空白にすると、コードや HTML コメントの前後の語がつながって読める
const MASK = '\u{FFFC}'

/**
フェンスとインデントのコードブロック・インラインコード・HTML コメントの中身を消した本文を返す。行の数は変えない
*/
export function maskCodeAndComments(body: string): string {
  const regions = findCodeRegions(body)
  let spanMasked = ''
  let position = 0
  for (const { start, end } of regions.spans) {
    spanMasked += body.slice(position, start) + body.slice(start, end).replaceAll(/[^\n\r]/gu, () => MASK)
    position = end
  }
  spanMasked += body.slice(position)
  return spanMasked.split('\n').map((line, index) => (regions.blockLines.has(index) ? '' : line)).join('\n')
    .replaceAll(HTML_COMMENT_PATTERN, comment => comment.replaceAll(/[^\n]/gu, () => MASK))
}
