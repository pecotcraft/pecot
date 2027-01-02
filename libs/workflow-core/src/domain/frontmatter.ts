// YAML フロントマター付き Markdown から、フロントマターと冒頭のコメントを取り除く。

// ^---\n で始まり、\n---\n で終わる
// 先頭の空白の連続と、本文の最短一致が、空白を取り合う。入力はフロントマター付きの Markdown 1 ファイルで、
// Python の同名の正規表現と同じ範囲を取るため、この形を保つ。
// eslint-disable-next-line regexp/no-super-linear-backtracking -- 空白の連続が長い入力でだけ遅くなる。取る範囲を Python と揃えるため書き換えない
const FRONTMATTER_PATTERN = /^---\s*\n(.*?)\n---\s*/su

// 本文先頭のガイドコメント（テンプレートの「読者:／書き方:／フィールド:」ブロック）。
// 前後の空白・空行ごと 1 ブロックだけ食う。本文途中のコメントは対象外。
const LEADING_HTML_COMMENT_PATTERN = /^\s*<!--.*?-->\s*/su

/**
本文先頭の HTML コメントブロックを 1 つだけ除去する。
テンプレートは、冒頭に書き方ガイドの HTML コメントを持つ。
利用者が消し忘れたまま投稿しても GitHub 本文に残らないよう、パース時に取り除く（#958 F-02）。
本文途中の `<details>` 等の HTML には触れない
*/
export function stripLeadingHtmlComment(body: string): string {
  return body.replace(LEADING_HTML_COMMENT_PATTERN, '')
}

/**
フロントマターを落とした本文を返す（不正・不在なら原文をそのまま返す）。
パース前の素朴な走査（プレースホルダ検証など）で本文だけを対象にするための寛容なヘルパで、検証はしない
*/
export function stripFrontmatter(content: string): string {
  const match = FRONTMATTER_PATTERN.exec(content)
  return match === null ? content : content.slice(match[0].length)
}
