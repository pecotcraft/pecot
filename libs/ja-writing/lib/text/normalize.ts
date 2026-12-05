// KNP に渡す文の形。半角の英数字と記号を全角にする（Juman++ と KNP は行頭の #・+・* を特別な行として読む）。
// 和文に接する半角の空白と改行は除き、英字の語の間の空白は全角の空白にする。
// 文字の種類ごとに連続の長さを数え、RUNS の上限を超えた文字は除く。

export interface Normalized {
  readonly text: string
  // text の各 UTF-16 単位の、元の文での位置
  readonly origins: readonly number[]
}

const FULL_WIDTH_OFFSET = 0xFE_E0
const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x30_00)
const DROPPED = new Set(['\n', '\r', '\t'])
// 長音と波線。Juman++ はカタカナとひらがなの両方に分類する
const PROLONGED = new Set([0x30_FC, 0x30_1C, 0xFF_5E, 0x22_3C])

type Range = readonly [number, number]

function isInRanges(code: number, ranges: readonly Range[]): boolean {
  return ranges.some(([first, last]) => code >= first && code <= last)
}

interface Run {
  readonly limit: number
  readonly includes: (code: number) => boolean
}

// 連続の上限を設ける文字の種類。
// KNP は形態素を 128 バイト（system/const.h の WORD_LEN_MAX）の配列に読み込むため、全角の英数字と記号は 42 字までにする。
// Juman++ は、辞書の仕様で chunking を指定した種類（jumandic_spec.cc）の連続のすべての部分を未定義語の候補にする。
// メモリの使用量は連続の長さの 2〜3 乗で増える（漢字 1,000 字で約 6.6 GB）ため、その 4 種類は 100 字までにする。
// 4 種類の範囲は Juman++ 2.0.0-rc4 の getCodeType（src/util/characters.cc）と同じ。
const RUNS: readonly Run[] = [
  { limit: 42, includes: code => code >= 0xFF_01 && code <= 0xFF_5E },
  { limit: 100, includes: code => PROLONGED.has(code) || isInRanges(code, [[0x30_A0, 0x30_FA], [0x30_FD, 0x30_FF]]) },
  { limit: 100, includes: code => isInRanges(code, [[0x4E_00, 0x9F_FF]]) || [0x30_05, 0x30_07, 0x25_CB].includes(code) },
  { limit: 100, includes: code => PROLONGED.has(code) || isInRanges(code, [[0x30_40, 0x30_9F]]) },
  {
    limit: 100,
    includes: code => isInRanges(code, [[0x40, 0x5B], [0x60, 0x7B], [0xBF, 0x1_00], [0xFF_20, 0xFF_3B], [0xFF_40, 0xFF_5B], [0x3_70, 0x3_FF], [0x4_00, 0x4_FF]]),
  },
]

function isPrintableAscii(code: number | undefined): boolean {
  return code !== undefined && code > 0x20 && code < 0x7F
}

export function normalize(sentence: string): Normalized {
  let text = ''
  const origins: number[] = []
  // 除かなかった文字だけで数えた、種類ごとの連続の長さ
  let lengths = RUNS.map(() => 0)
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
    const convertedCode = converted.codePointAt(0) ?? 0
    const next = RUNS.map((run, index) => (run.includes(convertedCode) ? (lengths.at(index) ?? 0) + 1 : 0))
    if (RUNS.some((run, index) => (next.at(index) ?? 0) > run.limit)) continue
    lengths = next
    text += converted
    origins.push(position)
  }
  return { text, origins }
}
