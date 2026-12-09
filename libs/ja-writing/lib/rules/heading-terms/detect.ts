// 項目名の語が、比べる先の一覧で使われているかを調べ、使われていない語を返す。
import { bunsetsuOf, tokensOf } from '../../text/tokens.ts'
import type { Bunsetsu, Token } from '../../text/tokens.ts'
import type { Terms } from './terms.ts'

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
// eslint-disable-next-line security/detect-unsafe-regex -- 先頭に固定し、短い項目名にだけ使う
const NUMBERING = /^\s*(?:\d+(?:\.[a-z\d]+)*\.?|[a-z]\.)\s+/u
// サ変名詞か動詞へ「の」「を」「が」で係る組は、助詞を替えた形も本文から探す
const SWAPPABLE = new Set(['の', 'を', 'が'])
// 名詞に続くと、名詞と 1 つの語になる動詞（「メモ化される」「クリックしても」）
const LIGHT_VERBS = new Set(['する', 'できる', 'なる'])

interface Phrase {
  readonly content: readonly Token[]
  readonly functional: readonly Token[]
  // 読点で終わり、次の文節に係らない
  readonly isClosed: boolean
}

function normalize(text: string): string {
  return text.normalize('NFKC').replaceAll(/\s+/gu, '')
}

function join(tokens: readonly Token[]): string {
  return tokens.map(token => token.surface).join('')
}

function isLatin(token: Readonly<Token>): boolean {
  return !JAPANESE.test(token.surface)
}

// 名詞だけの文節が名詞の文節に続くときは、1 つの複合語にまとめる。名詞に続く「する」「できる」「なる」は名詞の文節に付ける
function phrasesOf(bunsetsu: readonly Bunsetsu[]): Phrase[] {
  const phrases: { content: Token[], functional: Token[], isClosed: boolean }[] = []
  for (const { tokens, content, functional } of bunsetsu) {
    if (content.length === 0) continue
    const isClosed = tokens.at(-1)?.posDetail === '読点'
    const previous = phrases.at(-1)
    const [verb] = content
    if (previous && !previous.isClosed && previous.content.at(-1)?.pos === '名詞' && content.length === 1 && verb?.pos === '動詞' && LIGHT_VERBS.has(verb.basicForm)) {
      previous.functional.push(verb, ...functional)
      previous.isClosed = isClosed
    }
    else if (previous && !previous.isClosed && previous.functional.length === 0 && previous.content.at(-1)?.pos === '名詞' && content[0]?.pos === '名詞') {
      previous.content.push(...content)
      previous.functional.push(...functional)
      previous.isClosed = isClosed
    }
    else {
      phrases.push({ content: [...content], functional: [...functional], isClosed })
    }
  }
  return phrases
}

function isKnownTerm(phrase: Readonly<Phrase>, terms: Readonly<Terms>): boolean {
  const whole = normalize(join(phrase.content))
  const hasVerb = phrase.content.some(token => token.pos === '動詞' || token.pos === '形容詞')
  const hasNoun = phrase.content.some(token => token.pos === '名詞')
  if (hasVerb && !hasNoun) return terms.inLabels(normalize(join(phrase.content) + join(phrase.functional)))
  if (!JAPANESE.test(whole) || terms.inLabels(whole)) return true
  const parts = phrase.content.filter(token => !isLatin(token)).map(token => normalize(token.surface))
  const isCompound = parts.length > 1 || (parts.length === 1 && parts.length < phrase.content.length)
  return isCompound && parts.every(part => terms.inLabels(part))
}

// 節をつなぐ組（「変更しても更新」）は、項目名の語の組でないので調べない
function isJoinedAsClause(modifier: Readonly<Phrase>): boolean {
  const last = modifier.content.at(-1)
  return last?.pos === '副詞' || last?.pos === '接続詞' || modifier.functional.some(token => token.posDetail === '接続助詞')
}

// 名詞から名詞か動詞へ係る組は、2 字以上の語がどちらも本文にあれば、組が本文に無くても使われている語とみなす。
// 1 字の語（側・形・先）と、動詞から名詞へ係る組（使う側・落ちたケース）は、組のまま探す
function isKnownWords(last: Readonly<Token>, first: Readonly<Token>, terms: Readonly<Terms>): boolean {
  const isWord = (token: Readonly<Token>) => token.surface.length >= 2 && terms.inText(normalize(token.surface))
  return last.pos === '名詞' && (first.pos === '名詞' || first.pos === '動詞') && isWord(last) && isWord(first)
}

function formsOf(modifier: Readonly<Phrase>, head: Readonly<Phrase>, tail: string): Set<string> {
  const last = modifier.content.at(-1)
  const first = head.content[0]
  const tails = new Set([tail])
  if (SWAPPABLE.has(tail) && (first?.posDetail === 'サ変接続' || first?.pos === '動詞')) {
    for (const particle of [...SWAPPABLE, '']) tails.add(particle)
  }
  const forms = new Set<string>()
  for (const left of [last?.surface ?? '', join(modifier.content)]) {
    for (const particle of tails) {
      for (const right of [first?.surface ?? '', join(head.content)]) forms.add(normalize(left + particle + right))
    }
  }
  return forms
}

async function missingInPart(name: string, terms: Readonly<Terms>): Promise<string[]> {
  const whole = normalize(name)
  if (!JAPANESE.test(whole) || terms.isLabel(whole)) return []
  const phrases = phrasesOf(bunsetsuOf(await tokensOf(name)))
  const [only] = phrases
  if (only && phrases.length === 1) {
    if (isKnownTerm(only, terms)) return []
    const hasNoun = only.content.some(token => token.pos === '名詞')
    return [normalize(join(only.content) + (hasNoun ? '' : join(only.functional)))]
  }
  const missing: string[] = []
  const modifiers = phrases.slice(0, -1)
  const heads = phrases.slice(1)
  for (const [index, modifier] of modifiers.entries()) {
    const head = heads.at(index)
    const last = modifier.content.at(-1)
    const first = head?.content[0]
    if (!head || !last || !first || isLatin(last) || isLatin(first) || modifier.isClosed || isJoinedAsClause(modifier)) continue
    const tail = join(modifier.functional)
    if ([...formsOf(modifier, head, tail)].some(form => terms.inText(form)) || isKnownWords(last, first, terms)) continue
    missing.push(normalize(join(modifier.content) + tail + join(head.content)))
  }
  return missing
}

// 先頭の番号を外し、コロンの前後を別の項目名として調べる
export async function missingTermsOf(name: string, terms: Readonly<Terms>): Promise<string[]> {
  const parts = name.replace(NUMBERING, '').split(/[:：]/u).filter(part => part.trim() !== '')
  const results = await Promise.all(parts.map(part => missingInPart(part, terms)))
  return [...new Set(results.flat())]
}
