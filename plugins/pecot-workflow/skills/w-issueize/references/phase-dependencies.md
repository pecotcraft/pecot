# tasks.md の前提の読み方と写し方

Step 2 で 4 列の表が無い tasks.md を読むときに読む。Step 3 で前提を Issue のファイルへ写すときにも読む。

## 4 列の表が無い tasks.md

1. `Phase Dependencies`・`User Story Dependencies`・`Parallel Opportunities` の文から、フェーズの前提を読む
2. 種類はすべて「スタック可」とする
3. 読んだ結果を 4 列の表にして返信に示し、表が無かった旨を伝える

## blocked_by への写し方

| tasks.md の列 | `blocked_by` |
|---|---|
| `前提` のフェーズ | `issue`。そのフェーズのファイルのキー。Issue 化済みのフェーズは `owner/repo/N` |
| `種類` が「スタック可」 | `wait` を書かない |
| `種類` が「スタック不可」 | `wait: merge` と、`理由` のセルの文をそのまま写した `reason` |
