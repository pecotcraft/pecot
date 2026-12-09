// テンプレート由来の必須セクション抽出・検証。
//
// テンプレートの見出し構成を基準に、投稿本文がテンプレートどおりに編集されているかを判定する。
// issue / comment / pr の 3 コマンドが同じ厳しさで検証するよう、抽出器と検証器をここに集約する（#958 F-03）。
// テンプレートのファイルを読む関数は infra/template-store.ts が持つ。
//
// 正規表現は Python の CLI のものを写している。違いが出やすい点は次のとおり。
//   - 行頭と行末の区切りは `\n` だけにする。JS の m フラグは `\r` や U+2028 でも区切る
//   - `.` が `\r` や U+2028 を含むかは、s フラグで揃える
//   - 文字数と位置はコードポイントで数える（絵文字で数がずれない）
//   - コードブロックとインラインコードは、正規表現ではなく、GitHub と同じ形（CommonMark と GFM）の解析器で見つける

import { parse, postprocess, preprocess } from 'micromark'
import { gfm } from 'micromark-extension-gfm'

import { stripLeadingHtmlComment } from './frontmatter.js'
import { pythonStrip, splitCodePoints } from './python-format.js'

export interface SectionHeading {
  readonly level: number
  /**
  見出しの文字列。em-dash サマリ込み（例: `Progress — <現在地を1行で>`）
  */
  readonly name: string
}

// 見出しの em-dash 一行サマリの上限文字数
export const SUMMARY_MAX_CHARS = 50

/**
テンプレに無い `##` / `###` 見出しと折りたたみを拒否するテンプレ名と、見出しを拒否したときに添える案内文。
掛ける検証は validateNoFold と validateClosedHeadings
*/
export const CLOSED_HEADINGS_BY_TEMPLATE: ReadonlyMap<string, string> = new Map([['plan', 'put decisions and rejected options under ## Approach, and assumptions under ## Questions']])

/**
Questions の節に、答えの出た質問と前提だけを書かせるテンプレ名。掛ける検証は validateAnsweredQuestions
*/
export const ANSWERED_QUESTIONS_TEMPLATES: ReadonlySet<string> = new Set(['plan'])

// 検証エラー文。テンプレの規約ブロックとの対応をテンプレートの単体テストが固定する
export const CHECKBOX_ERROR = 'checkbox syntax (- [ ] / 1. [ ]) is not allowed'
export const HORIZONTAL_RULE_ERROR = 'horizontal rules are not allowed'
export const EMOJI_ERROR = 'emoji are not allowed'
export const SOFT_BREAK_ERROR = 'a paragraph is broken across lines: GitHub shows line breaks as written, so write each paragraph on one line and separate paragraphs with a blank line'
export const SUMMARY_NOT_JAPANESE_ERROR = 'the summary must be written in Japanese'
export const SUMMARY_MULTI_SENTENCE_ERROR = 'the summary must be one sentence'

// GitHub が Markdown 描画時にサニタイズせず通す HTML タグのうち、投稿本文で実際に使うもの。
// この一覧に無いタグ形状の <...> は未編集プレースホルダ扱い（`<T>` のような型・メタ表記はバッククォートで囲んで書く）。
const ALLOWED_HTML_TAGS: ReadonlySet<string> = new Set([
  'a', 'b', 'blockquote', 'br', 'code', 'details', 'div', 'em', 'i', 'img', 'kbd', 'li', 'ol', 'p', 'pre', 'span',
  'strong', 'sub', 'summary', 'sup', 'table', 'td', 'th', 'tr', 'ul',
])

const HTML_COMMENT_PATTERN = /<!--.*?-->/gsu

const CHECKBOX_PATTERN = /^\s*(?:[*+-]|\p{Nd}+[).])\s+\[[ X]\](?:\s|$)/iu
// 水平線（thematic break）。setext 見出しの下線 `---` も同じ形で弾く（テンプレは ATX 見出しのみ）。
// CommonMark は区切りにタブも許す
// eslint-disable-next-line security/detect-unsafe-regex -- 行ごとに当てる。繰り返す群は同じ記号 1 文字と空白だけで、再試行は行の長さに比例して増えない
const THEMATIC_BREAK_PATTERN = /^ {0,3}([*_-])(?:[\t ]*\1){2,}[\t ]*$/u
// 引用（`>`）とリストマーカーの接頭辞。剥がした残りにも水平線・タスクリスト判定を当てる
const BLOCKQUOTE_PREFIX_PATTERN = /^[\t ]*>[\t ]?/u
const LIST_MARKER_PREFIX_PATTERN = /^[\t ]*(?:[*+-]|\p{Nd}+[).])[\t ]+/u
// 絵文字ショートコード（`:white_check_mark:` 等）。英字を含むものだけ（`10:30:00` は通す）
const EMOJI_SHORTCODE_PATTERN = /:[-\d+_]*[a-z][-\d+_a-z]*:/u
// サマリの日本語判定: ひらがな・カタカナ・CJK 統合漢字・々・半角カナ
const JAPANESE_CHARACTER_RANGES: readonly (readonly [number, number])[] = [
  [0x30_40, 0x30_9F], [0x30_A0, 0x30_FF], [0x4E_00, 0x9F_FF], [0x30_05, 0x30_05], [0xFF_66, 0xFF_9F],
]
const HEADING_PATTERN = /^(#{2,6})\s/u
// `<...>` トークン。改行を跨がせない（閉じ忘れで本文全体を飲み込むのを防ぐ）
const TOKEN_PATTERN = /<[^\n<>]+>/gu
// eslint-disable-next-line security/detect-unsafe-regex -- `<...>` 1 トークンに当てる。トークンは改行・山括弧を含まない
const HTML_TAG_PATTERN = /^<\/?([A-Za-z][\dA-Za-z-]*)(?:\s[^<>]*)?\/?>$/u
const AUTOLINK_URI_PATTERN = /^<[A-Za-z][\d+.A-Za-z-]*:\/\/[^\s<>]*>$/u
const AUTOLINK_EMAIL_PATTERN = /^<[^\s<>@]+@[^\s<>]+>$/u

// Emoji_Presentation=Yes の BMP 文字。
// 出典: Unicode 15.1 emoji-data.txt（Date: 2023-02-01）の Emoji_Presentation 行のうち U+1F000 未満。
// `⚠` `✓` `★` `→` `✗` は Emoji_Presentation=No なので含めない（U+FE0F を伴えば絵文字扱い）
const EMOJI_PRESENTATION_BMP_RANGES: readonly (readonly [number, number])[] = [
  [0x23_1A, 0x23_1B], [0x23_E9, 0x23_EC], [0x23_F0, 0x23_F0], [0x23_F3, 0x23_F3], [0x25_FD, 0x25_FE],
  [0x26_14, 0x26_15], [0x26_48, 0x26_53], [0x26_7F, 0x26_7F], [0x26_93, 0x26_93], [0x26_A1, 0x26_A1],
  [0x26_AA, 0x26_AB], [0x26_BD, 0x26_BE], [0x26_C4, 0x26_C5], [0x26_CE, 0x26_CE], [0x26_D4, 0x26_D4],
  [0x26_EA, 0x26_EA], [0x26_F2, 0x26_F3], [0x26_F5, 0x26_F5], [0x26_FA, 0x26_FA], [0x26_FD, 0x26_FD],
  [0x27_05, 0x27_05], [0x27_0A, 0x27_0B], [0x27_28, 0x27_28], [0x27_4C, 0x27_4C], [0x27_4E, 0x27_4E],
  [0x27_53, 0x27_55], [0x27_57, 0x27_57], [0x27_95, 0x27_97], [0x27_B0, 0x27_B0], [0x27_BF, 0x27_BF],
  [0x2B_1B, 0x2B_1C], [0x2B_50, 0x2B_50], [0x2B_55, 0x2B_55], [0x32_97, 0x32_97], [0x32_99, 0x32_99],
]

// 絵文字面（Mahjong / Domino / Playing Cards から Symbols and Pictographs Extended-A まで）。
// この範囲にある非絵文字ブロック（Enclosed Alphanumeric Supplement 等）も意図して弾く。
// 本文で使う場面が無く、範囲指定を単純に保つため。
const EMOJI_PLANE_FIRST = 0x1_F0_00
const EMOJI_PLANE_LAST = 0x1_FA_FF
// 異体字セレクタ 16（直前の文字を絵文字表示にする）
const EMOJI_VARIATION_SELECTOR = 0xFE_0F
// 文の区切り。半角 `.` は `v1.2` のような表記があるため含めない
const SENTENCE_END_CHARACTERS: ReadonlySet<string> = new Set(splitCodePoints('。！？!?'))
// 1 文判定の前にサマリ末尾から除く閉じ括弧類（`「完了。」` を 1 文として扱う）
const CLOSING_BRACKETS: ReadonlySet<string> = new Set(splitCodePoints('」』）】〕〉》］｝"\'”’)]}'))

// 抽出

// `##`〜`######` の後に空白が続き、その後に文字が 1 つ以上ある行を見出しとして読む
// （空白だけが続く行は、空白が 2 文字以上のときだけ名前が空の見出しになる）
function parseTemplateHeading(line: string): SectionHeading | undefined {
  const level = /^#*/u.exec(line)?.[0].length ?? 0
  if (level < 2 || level > 6) return undefined
  const afterHashes = line.slice(level)
  const text = afterHashes.trimStart()
  const whitespaceLength = afterHashes.length - text.length
  return whitespaceLength === 0 || (text === '' && whitespaceLength < 2) ? undefined : { level, name: pythonStrip(text) }
}

/**
テンプレートの内容から見出しセクションを抽出する（レベル情報付き）。
フロントマター（先頭の `---` と次の `---` の間）と、その後ろの先頭の HTML コメント（書き方ガイド）は読み飛ばし、`##`〜`######` で始まる行を拾う
*/
export function extractSectionsFromTemplate(template: string): readonly SectionHeading[] {
  let body = template
  if (template.startsWith('---')) {
    const second = template.indexOf('---', 3)
    if (second !== -1) body = template.slice(second + 3)
  }
  body = stripLeadingHtmlComment(body)
  const sections: SectionHeading[] = []
  for (const line of body.split('\n')) {
    const heading = parseTemplateHeading(line)
    if (heading !== undefined) sections.push(heading)
  }
  return sections
}

// 見出しの検索

function escapeRegularExpression(text: string): string {
  return text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)
}

// 本文の中で、行頭から始まる見出しを探す。`^` は直前が改行か本文の先頭の位置
function findHeading(body: string, pattern: string): RegExpExecArray | null {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 見出しの文字列は escape 済み
  return new RegExp(String.raw`(?<![^\n])${pattern}`, 'u').exec(body)
}

function findEmDashHeading(body: string, prefix: string, base: string): RegExpExecArray | null {
  return findHeading(body, String.raw`${escapeRegularExpression(prefix)}\s+${escapeRegularExpression(base)}\s+—\s+(\S[^\n]*)`)
}

const EM_DASH_SEPARATOR = ' — '

function baseOf(name: string): string {
  return name.split(EM_DASH_SEPARATOR, 1)[0] ?? name
}

/**
必須セクションの存在を確認する（見出しレベルも検証）。不足している見出しの表記を返す（例: `### Done — <summary>`）。
em-dash 付きの見出しは「ベース名 + em-dash + サマリ」の形があるかだけを見る。
サマリの規則（文字数・日本語・1 文）は validateHeadingSummaries が、未編集の `<...>` の残存は validateBodyStyle が見る（#962）。
それ以外の見出しはセクション名の前方一致をチェックする
*/
export function validateSections(body: string, requiredSections: readonly SectionHeading[]): readonly string[] {
  const missing: string[] = []

  for (const { level, name } of requiredSections) {
    const prefix = '#'.repeat(level)

    // em-dash 付きのテンプレ見出しは「ベース名 + em-dash + サマリ」を要求
    if (name.includes(EM_DASH_SEPARATOR)) {
      const base = baseOf(name)
      if (findEmDashHeading(body, prefix, base) === null) missing.push(`${prefix} ${base} — <summary>`)
      continue
    }

    // それ以外は前方一致チェック（セクション名で始まればよい）
    if (findHeading(body, String.raw`${escapeRegularExpression(prefix)}\s+${escapeRegularExpression(name)}`) === null) missing.push(`${prefix} ${name}`)
  }
  return missing
}

function isJapaneseCharacter(character: string): boolean {
  const code = character.codePointAt(0) ?? 0
  return JAPANESE_CHARACTER_RANGES.some(([first, last]) => code >= first && code <= last)
}

// em-dash サマリの規則違反（文字数・日本語・1 文）を返す
function summaryErrors(summary: string): readonly string[] {
  const errors: string[] = []
  const characters = splitCodePoints(summary)
  if (characters.length > SUMMARY_MAX_CHARS) errors.push(`the summary is ${String(characters.length)} characters (limit: ${String(SUMMARY_MAX_CHARS)})`)
  if (characters.every(character => !isJapaneseCharacter(character))) errors.push(SUMMARY_NOT_JAPANESE_ERROR)
  let end = characters.length
  while (end > 0 && CLOSING_BRACKETS.has(characters[end - 1] ?? '')) end -= 1
  if (characters.slice(0, Math.max(end - 1, 0)).some(character => SENTENCE_END_CHARACTERS.has(character))) errors.push(SUMMARY_MULTI_SENTENCE_ERROR)
  return errors
}

/**
em-dash 見出しのサマリが規則を満たすか確認し、違反の表記を返す。
規則は文字数・日本語・1 文である
（例: `## Verified — the summary must be written in Japanese`）。
見出し自体が無いものは validateSections が不足として返すため、ここでは扱わない
*/
export function validateHeadingSummaries(body: string, requiredSections: readonly SectionHeading[]): readonly string[] {
  const errors: string[] = []
  for (const { level, name } of requiredSections) {
    if (!name.includes(EM_DASH_SEPARATOR)) continue
    const prefix = '#'.repeat(level)
    const base = baseOf(name)
    const found = findEmDashHeading(body, prefix, base)
    if (found === null) continue
    const summary = pythonStrip(found[1] ?? '')
    errors.push(...summaryErrors(summary).map(message => `${prefix} ${base} — ${message}`))
  }
  return errors
}

// マスク

interface MaskedFences {
  readonly lines: readonly string[]
  readonly hasUnclosedFence: boolean
}

interface OffsetRange {
  readonly start: number
  readonly end: number
}

// コードブロックの行（`\n` で分けた行の番号）・閉じていないフェンスの有無・コードスパンの字句の範囲・行末の改行がコードスパンの中にある行
interface CodeRegions {
  readonly blockLines: ReadonlySet<number>
  readonly hasUnclosedFence: boolean
  readonly spans: readonly OffsetRange[]
  readonly spanBreakLines: ReadonlySet<number>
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
  const fenceSequences: number[] = []
  const spans: OffsetRange[] = []
  const spanBreakLines = new Set<number>()

  for (const [kind, token] of events) {
    if (kind !== 'enter') continue
    const range = { start: token.start.offset, end: token.end.offset }
    if (token.type === 'codeFenced' || token.type === 'codeIndented') blocks.push(range)
    else if (token.type === 'codeFencedFenceSequence') fenceSequences.push(range.start)
    else if (CODE_SPAN_TOKEN_TYPES.has(token.type)) spans.push(range)
    else if (token.type === 'codeText') {
      for (let index = body.indexOf('\n', range.start); index !== -1 && index < range.end; index = body.indexOf('\n', index + 1)) spanBreakLines.add(lineIndexAt(body, index))
    }
  }

  const blockLines = new Set<number>()
  let hasUnclosedFence = false
  for (const { start, end } of blocks) {
    if (fenceSequences.filter(offset => offset >= start && offset < end).length === 1) hasUnclosedFence = true
    // 項目や引用が終わって閉じたブロックは、終了の位置が次の行の頭になる
    const last = lineIndexAt(body, Math.max(start, end - 1))
    for (let line = lineIndexAt(body, start); line <= last; line += 1) blockLines.add(line)
  }
  return { blockLines, hasUnclosedFence, spans, spanBreakLines }
}

// コードスパンの中身を spanFill に、コードブロックの行を空文字に、HTML コメントの中身を fill に置き換えた行を返す。改行は残す
function maskWith(body: string, regions: CodeRegions, fill: string, spanFill = fill): readonly string[] {
  let spanMasked = ''
  let position = 0
  for (const { start, end } of regions.spans) {
    spanMasked += body.slice(position, start) + body.slice(start, end).replaceAll(/[^\n\r]/gu, () => spanFill)
    position = end
  }
  spanMasked += body.slice(position)
  return spanMasked.split('\n').map((line, index) => (regions.blockLines.has(index) ? '' : line)).join('\n')
    .replaceAll(HTML_COMMENT_PATTERN, comment => comment.replaceAll(/[^\n]/gu, () => fill))
    .split('\n')
}

// コードブロック・インラインコード・HTML コメントの中身を空白に置き換えた行リストを返す
function maskedLines(body: string): MaskedFences {
  const regions = findCodeRegions(body)
  return { lines: maskWith(body, regions, ' '), hasUnclosedFence: regions.hasUnclosedFence }
}

/**
フェンスとインデントのコードブロック・インラインコード・HTML コメントの中身を消した本文を返す。行の数は変えない
*/
export function maskCodeAndComments(body: string): string {
  return maskedLines(body).lines.join('\n')
}

// 記法の判定

interface TokenMatch {
  readonly text: string
  readonly index: number
}

// 行の中の `<...>` トークンを、出てくる順に返す
function tokensIn(line: string): readonly TokenMatch[] {
  const tokens: TokenMatch[] = Array.from(line.matchAll(TOKEN_PATTERN), match => ({ text: match[0], index: match.index }))
  return tokens
}

function isHorizontalRuleTag(token: string): boolean {
  const tag = HTML_TAG_PATTERN.exec(token)
  return tag !== null && (tag[1] ?? '').toLowerCase() === 'hr'
}

// 行頭の引用 `>` とリストマーカーを 1 段ずつ剥がした行を、元の行から順に返す。
// `> ---`・`- ***`・`> - [ ] x` のように引用・リストの中に置いた水平線とタスクリストも GitHub は描画するため、剥がした各段で判定する。
// `- - -` のように剥がすと崩れる形があるため、剥がす前の行も残す
function containerVariants(line: string): readonly string[] {
  const variants = [line]
  let current = line
  for (;;) {
    const match = BLOCKQUOTE_PREFIX_PATTERN.exec(current) ?? LIST_MARKER_PREFIX_PATTERN.exec(current)
    if (match === null) return variants
    current = current.slice(match[0].length)
    variants.push(current)
  }
}

function hasCheckbox(line: string): boolean {
  return containerVariants(line).some(variant => CHECKBOX_PATTERN.test(variant))
}

// 水平線の行か、`<hr>` タグを含むか
function hasHorizontalRule(line: string): boolean {
  return containerVariants(line).some(variant => THEMATIC_BREAK_PATTERN.test(variant)) || tokensIn(line).some(token => isHorizontalRuleTag(token.text))
}

function isEmojiPresentationBmp(code: number): boolean {
  return EMOJI_PRESENTATION_BMP_RANGES.some(([first, last]) => code >= first && code <= last)
}

// 絵文字面の文字・Emoji_Presentation の BMP 文字・U+FE0F 付きの文字・ショートコードを含むか
function hasEmoji(line: string): boolean {
  if (EMOJI_SHORTCODE_PATTERN.test(line)) return true
  return splitCodePoints(line).some((character, index) => {
    const code = character.codePointAt(0) ?? 0
    return (code >= EMOJI_PLANE_FIRST && code <= EMOJI_PLANE_LAST) || isEmojiPresentationBmp(code) || (code === EMOJI_VARIATION_SELECTOR && index > 0)
  })
}

// `<...>` トークンが正当な記法（HTML タグ / autolink / 比較表記）か
function isAllowedToken(token: string): boolean {
  // `<hr>` は水平線規則（hasHorizontalRule）が担当するため、ここでは許可扱い
  if (isHorizontalRuleTag(token)) return true
  // `<0.0.0>` `<1s>` のような比較・バージョン表現は候補から外す
  const head = String.fromCodePoint(token.codePointAt(1) ?? 0)
  if (!(head === '/' || head === '!' || /^\p{L}$/u.test(head))) return true

  const tag = HTML_TAG_PATTERN.exec(token)
  const isAllowedTag = tag !== null && ALLOWED_HTML_TAGS.has((tag[1] ?? '').toLowerCase())
  return isAllowedTag || AUTOLINK_URI_PATTERN.test(token) || AUTOLINK_EMAIL_PATTERN.test(token)
}

/**
投稿本文に使えない記法が残っていないかを判定する（#962）。
チェックボックス記法・水平線・絵文字・未編集プレースホルダ `<...>` を検出し、エラーメッセージを返す（問題がなければ空）。
コードフェンス・インラインコード・HTML コメントの中身は対象外（型・比較・メタ表記はバッククォートで囲めば通る）
*/
// 段落の続きと見なさない行の頭（見出し・リスト・表・引用・HTML タグ・画像・字下げ）
const NON_PARAGRAPH_LINE_PATTERN = /^(?:#{1,6}\s|\s*(?:[-*+]|\d+[.)])\s|\s*\||\s*>|\s*<|\s*!\[|\s{2,}\S)/

// 引用の行頭（`>` の段を剥がして、引用の中の段落も同じく判定する）と、GitHub の引用の種類の行（`[!WARNING]`）
const QUOTE_PREFIX_PATTERN = /^\s*>\s?/
const ALERT_MARKER_PATTERN = /^\[![A-Z]+\]\s*$/

function isParagraphLine(line: string): boolean {
  return line.trim() !== '' && !NON_PARAGRAPH_LINE_PATTERN.test(line)
}

/**
行頭の `>` の段数と、剥がした後の本文
*/
function quoteLevelAndText(line: string): readonly [number, string] {
  let level = 0
  let rest = line
  for (let match = QUOTE_PREFIX_PATTERN.exec(rest); match !== null; match = QUOTE_PREFIX_PATTERN.exec(rest)) {
    level += 1
    rest = rest.slice(match[0].length)
  }
  return [level, rest]
}

/**
同じ段の引用（段数 0 は地の文）の中で、地の文の行が続いているか
*/
function isContinuedParagraph(previous: string, line: string): boolean {
  const [previousLevel, previousText] = quoteLevelAndText(previous)
  const [level, text] = quoteLevelAndText(line)
  return previousLevel === level && !ALERT_MARKER_PATTERN.test(previousText.trim()) && isParagraphLine(previousText) && isParagraphLine(text)
}

/**
地の文の行を 2 行続けた段落があるか。行の種類はコードスパンを `` ` `` で埋めた行で、明示の改行（空白 2 つか `\\`）は元の行で判定する。
コードスパンの中の改行は空白として描かれるので数えない
*/
function hasSoftBreak(paragraphLines: readonly string[], originalLines: readonly string[], spanBreakLines: ReadonlySet<number>): boolean {
  return paragraphLines.some((line, index) => {
    const previous = paragraphLines[index - 1]
    const originalPrevious = originalLines[index - 1] ?? ''
    return previous !== undefined && !spanBreakLines.has(index - 1) && isContinuedParagraph(previous, line)
      && !originalPrevious.endsWith('  ') && !originalPrevious.endsWith('\\')
  })
}

export function validateBodyStyle(body: string): readonly string[] {
  const regions = findCodeRegions(body)
  // 何も言わずに通すとフェンス以降が丸ごと未検証になる（検証バイパス）
  if (regions.hasUnclosedFence) return ['code fence is not closed']

  const errors: string[] = []
  const lines = maskWith(body, regions, ' ')
  // 水平線の判定は '`' で置き換える（`**`x`**` の外側の `**` を空白にすると水平線に見えるため）
  const ruleLines = maskWith(body, regions, '`')
  const lineRules: readonly (readonly [string, (line: string) => boolean, readonly string[]])[] = [
    [CHECKBOX_ERROR, hasCheckbox, lines],
    [HORIZONTAL_RULE_ERROR, hasHorizontalRule, ruleLines],
    [EMOJI_ERROR, hasEmoji, lines],
  ]
  for (const [message, matches, target] of lineRules) {
    if (target.some(line => matches(line))) errors.push(message)
  }
  if (hasSoftBreak(maskWith(body, regions, ' ', '`'), body.split('\n'), regions.spanBreakLines)) errors.push(SOFT_BREAK_ERROR)

  const seen = new Set<string>()
  for (const line of lines) {
    const heading = HEADING_PATTERN.exec(line)
    for (const { text: token } of tokensIn(line)) {
      if (isAllowedToken(token)) continue
      const message = heading === null ? `unedited placeholder ${token} remains` : `unedited placeholder ${token} remains in the ${heading[1] ?? ''} heading`
      if (seen.has(message)) continue
      seen.add(message)
      errors.push(message)
    }
  }
  return errors
}

// 閉じた見出しと折りたたみ

/**
テンプレに無い `##` / `###` 見出しが本文に無いかを判定する。
`(level, 名前)` の組で比べる。名前は em-dash の前の部分で、サマリは見ない。
コードフェンス・インラインコード・HTML コメントの中の見出しは対象外で、`<details>` の中の見出しは対象にする。
h1 と h4 以下は縛らない。テンプレに無い見出しの表記を返す（例: `## Context`）。同じ見出しは 1 回だけ返す
*/
export function validateClosedHeadings(body: string, requiredSections: readonly SectionHeading[]): readonly string[] {
  const allowed = new Set(requiredSections.map(({ level, name }) => `${String(level)}\0${pythonStrip(baseOf(name))}`))
  const { lines, hasUnclosedFence } = maskedLines(body)
  if (hasUnclosedFence) return []

  const extra: string[] = []
  for (const line of lines) {
    const heading = parseTemplateHeading(line)
    if (heading === undefined || heading.level > 3) continue
    const name = pythonStrip(baseOf(heading.name))
    if (allowed.has(`${String(heading.level)}\0${name}`)) continue
    const label = `${'#'.repeat(heading.level)} ${name}`
    if (!extra.includes(label)) extra.push(label)
  }
  return extra
}

/**
折りたたみ（`<details>`）を 1 つも使わないかを判定する。
コードフェンス・インラインコード・HTML コメントの中の `<details>` は数えない。
未閉じのコードフェンスは空リストを返す（validateBodyStyle が別に出す）
*/
export function validateNoFold(body: string, stem: string): readonly string[] {
  const { lines, hasUnclosedFence } = maskedLines(body)
  if (hasUnclosedFence) return []

  const hasFold = lines.some(maskedLine => tokensIn(maskedLine).some(match => (HTML_TAG_PATTERN.exec(match.text)?.[1] ?? '').toLowerCase() === 'details'))
  return hasFold ? [`<details> is not allowed in the ${stem} comment`] : []
}

const LEVEL_1_OR_2_HEADING_PATTERN = /^ {0,3}#{1,2}(?:\s|$)/u
const QUESTIONS_HEADING_PATTERN = /^ {0,3}##\s+Questions(?:\s|$)/u
// eslint-disable-next-line security/detect-unsafe-regex -- 行ごとに当てる。マーカーの後の空白と本文の先頭の文字は重ならない
const TOP_LEVEL_ITEM_PATTERN = /^(?:[*+-]|\p{Nd}+[).])[\t ]+(\S.*)?$/u
const ANSWER_ITEM_PATTERN = /^[\t ]+(?:[*+-]|\p{Nd}+[).])[\t ]+A:[\t ]*\S/u
const QUESTION_PREFIX = 'Q:'
export const UNANSWERED_QUESTION_HINT = 'ask the user and write the answer in a nested "- A:" item before posting'
export const QUESTION_ITEM_HINT = 'write "- Q:" with a nested "- A:" item, or "- 前提:"'
const ASSUMPTION_PREFIX = '前提:'

interface QuestionItem {
  readonly text: string
  hasAnswer: boolean
}

function questionsSectionLines(body: string): readonly { readonly masked: string, readonly raw: string }[] | undefined {
  const { lines, hasUnclosedFence } = maskedLines(body)
  if (hasUnclosedFence) return undefined
  const raw = body.split('\n')
  const start = lines.findIndex(line => QUESTIONS_HEADING_PATTERN.test(line))
  if (start === -1) return undefined
  const section: { masked: string, raw: string }[] = []
  const following = lines.slice(start + 1).entries()
  for (const [offset, masked] of following) {
    if (LEVEL_1_OR_2_HEADING_PATTERN.test(masked)) break
    section.push({ masked, raw: raw.at(start + 1 + offset) ?? '' })
  }
  return section
}

/**
計画の Questions の節が「なし」か、`- Q:`（下に `- A:` の項目を持つ）と `- 前提:` の項目だけかを判定する。
答えの無い質問と、どちらでもない項目を、1 つずつ文にして返す。節が無いときと未閉じのフェンスは空リスト（ほかの検証が出す）
*/
export function validateAnsweredQuestions(body: string): readonly string[] {
  const section = questionsSectionLines(body)
  if (section === undefined) return []
  const content = section.filter(line => line.masked.trim() !== '')
  if (content.length === 1 && content[0]?.raw.trim() === 'なし') return []

  const errors: string[] = []
  const questions: QuestionItem[] = []
  let current: QuestionItem | undefined
  for (const { masked, raw } of content) {
    const item = TOP_LEVEL_ITEM_PATTERN.exec(masked)
    if (item !== null) {
      const text = (TOP_LEVEL_ITEM_PATTERN.exec(raw)?.[1] ?? '').trim()
      current = undefined
      if (text.startsWith(QUESTION_PREFIX)) {
        current = { text, hasAnswer: false }
        questions.push(current)
      }
      else if (!text.startsWith(ASSUMPTION_PREFIX)) {
        errors.push(`item that is neither Q: nor 前提: ${text}; ${QUESTION_ITEM_HINT}`)
      }
      continue
    }
    if (current !== undefined && ANSWER_ITEM_PATTERN.test(masked)) {
      current.hasAnswer = true
      continue
    }
    if (!/^[\t ]/u.test(masked)) errors.push(`item that is neither Q: nor 前提: ${raw.trim()}; ${QUESTION_ITEM_HINT}`)
  }
  const unanswered = questions.filter(question => !question.hasAnswer).map(question => `question without an answer: ${question.text}; ${UNANSWERED_QUESTION_HINT}`)
  return [...unanswered, ...errors]
}

const SUMMARY_HEADING_PATTERN = /^ {0,3}##\s+Summary(?:\s|$)/u
const IMAGE_ALT = String.raw`(?:[^[\]]|\[[^[\]]*\])*`
// eslint-disable-next-line security/detect-non-literal-regexp -- 固定の文字列から組み立てる。代替文は角括弧の入れ子 1 段までで、再試行は入力の長さに比例して増えない
const IMAGE_PATTERN = new RegExp(String.raw`!\[${IMAGE_ALT}\]\([^)]+\)|!\[${IMAGE_ALT}\]\[[^\]]*\]|<img(?![\p{L}\p{N}_])`, 'iu')

/**
Summary 節に画像の参照（Markdown 記法か `<img`）があるか。フェンス・インラインコード・HTML コメントの中は数えない。
記法は網羅しない。取りこぼしは screenshot の理由で避けられる
*/
export function hasSummaryImage(body: string): boolean {
  const { lines } = maskedLines(body)
  const start = lines.findIndex(line => SUMMARY_HEADING_PATTERN.test(line))
  if (start === -1) return false
  const section: string[] = []
  const following = lines.slice(start + 1)
  for (const line of following) {
    if (LEVEL_1_OR_2_HEADING_PATTERN.test(line)) break
    section.push(line)
  }
  return IMAGE_PATTERN.test(section.join('\n'))
}
