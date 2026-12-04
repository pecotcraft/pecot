// 項目名の語が、比べる先の一覧で使われているかを調べ、使われていない語を返す。
import { bunsetsuOf, tokensOf } from '../../text/tokens.ts'
import type { Bunsetsu, Token } from '../../text/tokens.ts'
import type { Terms } from './terms.ts'

const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
// eslint-disable-next-line security/detect-unsafe-regex -- 先頭に固定し、短い項目名にだけ使う
const NUMBERING = /^\s*(?:\d+(?:\.[a-z\d]+)*\.?|[a-z]\.)\s+/u
// 「の」「を」「が」で係る組は、サ変名詞と動詞に係るときに、助詞を替えた形も本文から探す
const SWAPPABLE = new Set(['の', 'を', 'が'])

interface Phrase {
  readonly content: readonly Token[]
  readonly functional: readonly Token[]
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

// 名詞だけの文節が名詞の文節に続くときは、1 つの複合語にまとめる
function phrasesOf(bunsetsu: readonly Bunsetsu[]): Phrase[] {
  const phrases: { content: Token[], functional: Token[] }[] = []
  for (const { content, functional } of bunsetsu) {
    if (content.length === 0) continue
    const previous = phrases.at(-1)
    if (previous?.functional.length === 0 && previous.content.at(-1)?.pos === '名詞' && content[0]?.pos === '名詞') {
      previous.content.push(...content)
      previous.functional.push(...functional)
    }
    else {
      phrases.push({ content: [...content], functional: [...functional] })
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
    if (!head || !last || !first || isLatin(last) || isLatin(first)) continue
    const tail = join(modifier.functional)
    if ([...formsOf(modifier, head, tail)].every(form => !terms.inText(form))) {
      missing.push(normalize(join(modifier.content) + tail + join(head.content)))
    }
  }
  return missing
}

// 先頭の番号を外し、コロンの前後を別の項目名として調べる
export async function missingTermsOf(name: string, terms: Readonly<Terms>): Promise<string[]> {
  const parts = name.replace(NUMBERING, '').split(/[:：]/u).filter(part => part.trim() !== '')
  const results = await Promise.all(parts.map(part => missingInPart(part, terms)))
  return [...new Set(results.flat())]
}
