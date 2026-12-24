// 参照 yaml（レイアウトの宣言）の `examples` から、ページの雛形（フロントマター）を取り出す。
// `slide_page` が雛形を書き出すときと、`slide_create` が初期ページを作るときに共用する。

import { parse } from 'yaml'

import { isRecord } from '../_shared/json.js'

/**
雛形として成立するフロントマターの先頭・末尾。
*/
const FRONTMATTER_DELIMITER = '---'

/**
examples のうち、frontmatter が文字列である最初の要素の中身を取り出す。

文字列の値をそのまま使い、stringify はしない (コメント・引用符・キー順が書き換わり、参照 yaml が示した雛形と別物のページになる)。
取り出せないと undefined を返し、呼び出し側が失敗応答にする。
*/
export function extractSkeleton(referenceText: string): string | undefined {
  const reference: unknown = parse(referenceText)
  const examples: unknown = isRecord(reference) ? reference['examples'] : undefined
  if (!Array.isArray(examples)) return undefined
  const frontmatter = examples
    .map((example: unknown) => (isRecord(example) ? example['frontmatter'] : undefined))
    .find(value => typeof value === 'string')
  const body = frontmatter?.trimEnd() ?? ''
  return body === '' ? undefined : `${body}\n`
}

/**
取り出した雛形がフロントマターとして成立しているか。

参照 yaml の examples が `---` で囲まれていないと、そのまま書き出したページは
「フロントマター無しの Markdown 本文」になりレイアウトが当たらない。書き込む前に弾く。
*/
export function isFrontmatterBlock(skeleton: string): boolean {
  // 末尾の改行を落としてから両端を見る。`---` 1 本だけの雛形は startsWith 側で落ちる。
  const trimmed = skeleton.trimEnd()
  return trimmed.startsWith(`${FRONTMATTER_DELIMITER}\n`) && trimmed.endsWith(FRONTMATTER_DELIMITER)
}
