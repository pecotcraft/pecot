// KNP に渡す文の形。半角の英数字と記号を全角にする（Juman++ と KNP は行頭の #・+・* を特別な行として読む）。
// 和文に接する半角の空白と改行は除き、英字の語の間の空白は全角の空白にする。
// 全角の英数字と記号の連続は 42 字までにし、超えた文字は除く。

export interface Normalized {
  readonly text: string
  // text の各 UTF-16 単位の、元の文での位置
  readonly origins: readonly number[]
}

const FULL_WIDTH_OFFSET = 0xFE_E0
const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x30_00)
const DROPPED = new Set(['\n', '\r', '\t'])
// Juman++ は 4,096 バイトを超える文を解析しないので、全角の英数字と記号の連続（インラインコードを埋めた Ｘ の並びや URL）を短くする。この連続は規則の報告の対象になる動詞を含まない。
// 42 字（126 バイト）は KNP が読める形態素の長さ（system/const.h の WORD_LEN_MAX、128 バイト）に収まる。超える形態素は knp.ts の splitLongMorphemes が分割する
const RUN_LIMIT = 42

function isFullWidthAscii(code: number | undefined): boolean {
  return code !== undefined && code >= 0xFF_01 && code <= 0xFF_5E
}

function isPrintableAscii(code: number | undefined): boolean {
  return code !== undefined && code > 0x20 && code < 0x7F
}

export function normalize(sentence: string): Normalized {
  let text = ''
  const origins: number[] = []
  let run = 0
  for (let position = 0; position < sentence.length; position++) {
    const character = sentence.charAt(position)
    if (DROPPED.has(character)) continue
    const code = sentence.codePointAt(position)
    let converted = character
    if (character === ' ') {
      if (!isPrintableAscii(sentence.codePointAt(position - 1)) || !isPrintableAscii(sentence.codePointAt(position + 1))) continue
      converted = IDEOGRAPHIC_SPACE
    }
    else if (isPrintableAscii(code)) {
      converted = String.fromCodePoint((code ?? 0) + FULL_WIDTH_OFFSET)
    }
    run = isFullWidthAscii(converted.codePointAt(0)) ? run + 1 : 0
    if (run > RUN_LIMIT) continue
    text += converted
    origins.push(position)
  }
  return { text, origins }
}
