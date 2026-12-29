// draw.io の図形と線画のアイコンを、名前と検索用の語で検索する。

export type ShapeLibrary = 'aws' | 'azure' | 'icon'

interface Searchable {
  readonly title: string
  /**
  名前に無い検索用の語。空白で区切る
  */
  readonly tags: string
}

export interface VertexShape extends Searchable {
  readonly library: 'aws' | 'azure'
  /**
  mxCell の style にそのまま設定できる文字列
  */
  readonly style: string
  readonly width: number
  readonly height: number
}

export interface IconShape extends Searchable {
  readonly library: 'icon'
  /**
  `icon://<分類>/<名前>` の形の参照
  */
  readonly icon: string
}

export type DrawioShape = VertexShape | IconShape

const VENDORS: ReadonlySet<string> = new Set(['amazon', 'aws', 'azure', 'microsoft'])
const SKIPPED_IN_ACRONYM: ReadonlySet<string> = new Set(['and', 'for', 'of', 'the'])
const SHORTEST_PLURAL = 4

// 一致の強さの順。値の小さいものを先に並べる
const RANK = { sameName: 0, wordsInName: 1, prefixesInName: 2, prefixesInTags: 3 }

// `App Services` を `app service` で検索できるよう、複数形をそろえる。`ecs` のような短い略称は変えない
function singular(word: string): string {
  if (word.length < SHORTEST_PLURAL || !word.endsWith('s') || word.endsWith('ss')) return word
  return word.endsWith('ies') ? `${word.slice(0, -'ies'.length)}y` : word.slice(0, -1)
}

function wordsOf(text: string): readonly string[] {
  return text.toLowerCase().split(/[^\da-z]+/).filter(word => word !== '').map(word => singular(word))
}

// `Amazon Bedrock` を `Bedrock` と比べられるよう、先頭の提供元の名前を外す。提供元の名前だけの語は残す
function withoutVendor(words: readonly string[]): readonly string[] {
  const start = words.findIndex(word => !VENDORS.has(word))
  return start === -1 ? words : words.slice(start)
}

function initialsOf(words: readonly string[]): readonly string[] {
  const initialed = words.filter(word => !SKIPPED_IN_ACRONYM.has(word))
  return initialed.length > 1 ? [initialed.map(word => word.charAt(0)).join('')] : []
}

function nameKey(words: readonly string[]): string {
  return withoutVendor(words).join(' ')
}

/**
検索の語と同じなら、名前が一致したとみなす語。名前と、括弧の中の略称と、名前の頭文字をつないだ略称
*/
function namesOf(shape: DrawioShape): readonly string[] {
  const outside = withoutVendor(wordsOf(shape.title.replaceAll(/\([^)]*\)/g, ' ')))
  const inside = shape.title.matchAll(/\(([^)]*)\)/g).map(match => nameKey(wordsOf(match[1] ?? ''))).toArray()
  return [
    nameKey(wordsOf(shape.title)),
    outside.join(' '),
    ...inside,
    // 線画のアイコンの名前は略称で呼ばないので、頭文字で一致させない
    ...(shape.library === 'icon' ? [] : initialsOf(outside)),
  ]
}

function hasEveryPrefix(words: readonly string[], query: readonly string[]): boolean {
  return query.every(term => words.some(word => word.startsWith(term)))
}

function rankOf(shape: DrawioShape, query: readonly string[]): number | undefined {
  if (query.length === 0) return undefined
  if (namesOf(shape).includes(query.join(' '))) return RANK.sameName
  const name = wordsOf(shape.title)
  if (query.every(term => name.includes(term))) return RANK.wordsInName
  if (hasEveryPrefix(name, query)) return RANK.prefixesInName
  return hasEveryPrefix([...name, ...wordsOf(shape.tags)], query) ? RANK.prefixesInTags : undefined
}

/**
検索の語がすべて一致する図形を、一致の強い順、名前の短い順、一覧の順に並べて返す。
英数字の語が無ければ、1 つも一致しない。
*/
export function searchShapes(shapes: readonly DrawioShape[], query: string, library?: ShapeLibrary): readonly DrawioShape[] {
  const terms = withoutVendor(wordsOf(query))
  return shapes
    .filter(shape => library === undefined || shape.library === library)
    .map(shape => ({ shape, rank: rankOf(shape, terms) }))
    .filter((entry): entry is { readonly shape: DrawioShape, readonly rank: number } => entry.rank !== undefined)
    .toSorted((left, right) => left.rank - right.rank || left.shape.title.length - right.shape.title.length)
    .map(({ shape }) => shape)
}
