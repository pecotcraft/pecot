# Contract: `drawio_search`

draw.io の図に使用する図形を検索する、読み取り専用のツール。外部のサービスには接続しない。

## 入力

| 引数 | 必須 | 内容 |
|---|---|---|
| `query` | はい | 検索する語。例は `bedrock`、`private subnet`。空の文字列は受け付けない |
| `library` | いいえ | 検索の対象。`aws`・`azure`・`icon` のどれか。指定が無ければ、すべてを検索する |
| `limit` | いいえ | 結果の最大の件数。1〜50 の整数で、既定は 10 |

`icon` は、`assets/drawio-icons/` の線画のアイコンを指す。

## 出力

`structuredContent` と、同じ内容の JSON のテキストを返す。

| キー | 内容 |
|---|---|
| `shapes[].library` | `aws`・`azure`・`icon` のどれか |
| `shapes[].title` | 図形の名前 |
| `shapes[].style` | `aws` と `azure` だけ。`mxCell` の `style` にそのまま設定できる文字列 |
| `shapes[].width`・`shapes[].height` | `aws` と `azure` だけ。図形の標準の大きさ |
| `shapes[].icon` | `icon` だけ。`icon://<分類>/<名前>` の形の参照 |
| `total` | 一致した図形の件数。`limit` を超えた分も含む |

- 結果は、名前が一致するものを先にし、同じ順位では名前の短いものを先にする
- 一致する図形が無いときは、`shapes` を空の配列にして返す。エラーにはしない
