// 日本語 WordNet（OMW 1.4 の omw-ja）の動詞の索引。scripts/resources/wordnet.sh が導入先に verbs.json を作る。
import { readFileSync } from 'node:fs'
import path from 'node:path'

export interface Synset {
  readonly definition: string
  readonly lemmas: readonly string[]
}

export interface WordNet {
  // 見出しの動詞の synset の ID。見出しが無ければ空
  readonly sensesOf: (head: string) => readonly string[]
  readonly synsetOf: (id: string) => Synset | undefined
}

export interface WordNetIndex {
  readonly senses: Readonly<Record<string, readonly string[]>>
  readonly synsets: Readonly<Record<string, Synset>>
}

export const INDEX_FILE = 'verbs.json'

function isIndex(value: unknown): value is WordNetIndex {
  return typeof value === 'object' && value !== null && 'senses' in value && 'synsets' in value
}

export function wordNetOf(index: Readonly<WordNetIndex>): WordNet {
  const senses = new Map(Object.entries(index.senses))
  const synsets = new Map(Object.entries(index.synsets))
  return {
    sensesOf: head => senses.get(head) ?? [],
    synsetOf: id => synsets.get(id),
  }
}

export function openWordNet(root: string): WordNet {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 導入先は XDG_CACHE_HOME と資源の名前から決まる
  const index: unknown = JSON.parse(readFileSync(path.join(root, INDEX_FILE), 'utf8'))
  if (!isIndex(index)) throw new TypeError(`${INDEX_FILE} in ${root} is not a WordNet index`)
  return wordNetOf(index)
}

// 見出しの組の synset の和集合。組の順を保つ
export function sensesOfKeys(wordNet: Readonly<WordNet>, keys: readonly string[]): string[] {
  return [...new Set(keys.flatMap(key => wordNet.sensesOf(key)))]
}
