// 比べる先の一覧。scripts/resources/heading-terms.sh が導入先に、項目名の一覧と本文の一覧を書く。
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const LABELS_FILE = 'labels.txt'
export const TEXT_FILE = 'text.txt'

export interface Terms {
  // 項目名の全体が、一覧の項目名と一致する
  readonly isLabel: (name: string) => boolean
  // 一覧の項目名のどれかに、語の途中で終わらずに含まれる
  readonly inLabels: (part: string) => boolean
  // 一覧の本文に、語の途中で終わらずに含まれる
  readonly inText: (part: string) => boolean
}

const opened = new Map<string, Terms>()
const HAN = /\p{Script=Han}/u
const KATAKANA = /[\p{Script=Katakana}ー]/u

// 語の途中で終わる一致（「全体の形」と「全体の形式」）は数えない
export function hasWord(haystack: string, needle: string): boolean {
  const end = needle.at(-1) ?? ''
  const script = [HAN, KATAKANA].find(pattern => pattern.test(end))
  if (!script) return haystack.includes(needle)
  for (let index = haystack.indexOf(needle); index !== -1; index = haystack.indexOf(needle, index + 1)) {
    if (!script.test(haystack.charAt(index + needle.length))) return true
  }
  return false
}

function read(root: string, file: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 導入先は findResource が決める
  return readFileSync(path.join(root, file), 'utf8')
}

export function openTerms(root: string): Terms {
  const cached = opened.get(root)
  if (cached) return cached
  const joined = read(root, LABELS_FILE)
  const labels = new Set(joined.split('\n').filter(line => line !== ''))
  const text = read(root, TEXT_FILE)
  const terms: Terms = {
    isLabel: name => labels.has(name),
    inLabels: part => hasWord(joined, part),
    inText: part => hasWord(text, part),
  }
  opened.set(root, terms)
  return terms
}
