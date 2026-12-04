// KNP の基本句から、動詞と、日本語 WordNet で検索する見出しを取り出す。
// 用言の判定・範囲・代表表記は KNP の素性に従い、独自に品詞を判定しない。
import type { Morpheme, Tag } from '../../text/knp.ts'

export interface Verb {
  // 報告に示す見出し（「見る」「チェックする」「書き換える」）
  readonly label: string
  // WordNet で検索する見出しの組。先頭の組から検索し、語義が見つかった最初の組の和集合を使う
  readonly keys: readonly (readonly string[])[]
  // 文の中での位置（KNP に渡した文の UTF-16 単位）と長さ
  readonly offset: number
  readonly length: number
}

// 形式的な意味の動詞。代表表記と見出しのどちらかで判定する
const FORMAL = new Set(['する', '為る', 'なる', '成る', 'ある', '有る', 'いる', '居る', 'できる', '出来る'])
const QUOTE_OPENERS = new Set(['「', '『'])
const BROKEN = '\u{FFFD}'

function hasFeature(morpheme: Readonly<Morpheme>, feature: string): boolean {
  return morpheme.line.includes(`<${feature}>`)
}

function featureValue(text: string, name: string): string | undefined {
  const marker = `<${name}:`
  const start = text.indexOf(marker)
  return start === -1 ? undefined : text.slice(start + marker.length, text.indexOf('>', start))
}

// 「表記/読み」の表記
function written(representation: string): string {
  return representation.split('/', 1)[0] ?? ''
}

// 用言の形態素の範囲。<用言表記先頭> から、<用言見出接辞:テ形> と <用言表記末尾> のうち早い方まで
function predicateRange(morphemes: readonly Morpheme[]): readonly [number, number] | undefined {
  const start = morphemes.findIndex(morpheme => hasFeature(morpheme, '用言表記先頭'))
  if (start === -1) return undefined
  for (let index = start; index < morphemes.length; index++) {
    const morpheme = morphemes.at(index)
    if (morpheme && (morpheme.line.includes('<用言見出接辞:') || hasFeature(morpheme, '用言表記末尾'))) return [start, index + 1]
  }
  return undefined
}

function isQuotedWord(tag: Readonly<Tag>): boolean {
  return tag.features.includes('<括弧始>') && tag.features.includes('<括弧終>') && QUOTE_OPENERS.has(tag.surface.charAt(0))
}

// 用言代表表記の候補。候補ごとに、テ形などの後ろの語（~ より後ろ）を除いた表記にする
function predicateCandidates(tag: Readonly<Tag>): string[] {
  const representation = featureValue(tag.features, '用言代表表記')
  return representation === undefined ? [] : representation.split('?').map(candidate => written(candidate.split('~', 1)[0]?.split('+', 1)[0] ?? ''))
}

function usable(keys: readonly string[]): string[] {
  return [...new Set(keys.filter(key => key !== '' && !key.includes(BROKEN)))]
}

function verbOfTag(tag: Readonly<Tag>): Omit<Verb, 'offset'> & { readonly start: number } | undefined {
  if (!tag.features.includes('<用言:動>') || tag.features.includes('<複合辞>') || isQuotedWord(tag)) return undefined
  const range = predicateRange(tag.morphemes)
  if (range === undefined) return undefined
  const [first, end] = range
  const morphemes = tag.morphemes.slice(first, end)
  const start = tag.morphemes.slice(0, first).reduce((sum, morpheme) => sum + morpheme.surface.length, 0)
  const length = morphemes.reduce((sum, morpheme) => sum + morpheme.surface.length, 0)
  const verbs = morphemes.filter(morpheme => morpheme.pos === '動詞')
  const noun = morphemes.find(morpheme => hasFeature(morpheme, 'サ変動詞'))
  if (noun !== undefined) {
    const keys = usable([`${noun.base}+する`])
    return keys.length === 0 ? undefined : { label: `${noun.base}する`, keys: [keys], start, length }
  }
  const [verb] = verbs
  const last = verbs.at(-1)
  if (verb === undefined || last === undefined) return undefined
  if (verbs.length > 1) {
    if (FORMAL.has(last.base)) return undefined
    const compound = verbs.slice(0, -1).map(morpheme => morpheme.surface).join('') + last.base
    const keys = usable([compound])
    return keys.length === 0 ? undefined : { label: compound, keys: [keys], start, length }
  }
  const candidates = predicateCandidates(tag)
  if (FORMAL.has(verb.base) || candidates.some(candidate => FORMAL.has(candidate))) return undefined
  const potential = featureValue(verb.line, '可能動詞')
  const keys = [usable([verb.base]), usable(candidates), usable(potential === undefined ? [] : [written(potential)])]
  const groups = keys.filter((group, index) => group.length > 0 && keys.findIndex(other => other.join('\n') === group.join('\n')) === index)
  return { label: verb.base, keys: groups, start, length }
}

// 文の基本句から、動詞を出現の順に返す。
export function verbsOf(tags: readonly Tag[]): Verb[] {
  const verbs: Verb[] = []
  let offset = 0
  for (const tag of tags) {
    const verb = verbOfTag(tag)
    if (verb !== undefined) verbs.push({ label: verb.label, keys: verb.keys, offset: offset + verb.start, length: verb.length })
    offset += tag.surface.length
  }
  return verbs
}
