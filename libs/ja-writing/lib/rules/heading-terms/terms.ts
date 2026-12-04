// 比べる先の一覧。scripts/resources/heading-terms.sh が導入先に、項目名の一覧と本文の一覧を書く。
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const LABELS_FILE = 'labels.txt'
export const TEXT_FILE = 'text.txt'

export interface Terms {
  // 項目名の全体が、一覧の項目名と一致する
  readonly isLabel: (name: string) => boolean
  // 一覧の項目名のどれかに含まれる
  readonly inLabels: (part: string) => boolean
  // 一覧の本文に含まれる
  readonly inText: (part: string) => boolean
}

const opened = new Map<string, Terms>()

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
    inLabels: part => joined.includes(part),
    inText: part => text.includes(part),
  }
  opened.set(root, terms)
  return terms
}
