---
name: w-review
description: |
  PRをレビューし、指摘をPRに投稿します。自動レビューのワークフローが起こします。
  Use when the pecot auto-review workflow on GitHub Actions runs on a pull request — reviews the diff and posts the findings on the PR as inline comments and a findings list.
  Do NOT use for a local session, or for addressing the findings (use w-pr, where the PR author fixes the code and replies to each finding).
when_to_use: "自動レビューのワークフローが PR をレビューするとき"
---

# PR のレビュー

**PR 情報を取得→前回のレビューの確認（2 巡目以降）→diff をレビュー→指摘の番号付けと投稿。**

自動レビューのワークフロー（GitHub Actions）が、PR を作成したときに起動する。PR の diff を main がレビューし、指摘を PR に投稿して終わる。

## 手順

このスキルは指摘の投稿までを行う。コードの修正と指摘への対応は、PR を作成した側が w-pr の Step 5 で実施する。
このスキルが使う pecot-workflow の MCP ツール（`issue_comment_check`）はボードの設定を読まないので、引数の `project=<名前>` は読み飛ばす。

### Step 1: PR 情報を取得

引数の PR の本文・diff・既存レビューを読む。

公式の MCP の `pull_request_read` で、PR とレビューを読む。PR は `get`、レビューは `get_reviews`、行コメントのスレッドは `get_review_comments` で読む。

diff は `gh pr diff <PR番号> --repo <owner/repo>` で読む。長い diff がファイルとして渡されたときは、そのファイルを `Read` で読む。

PR の本文の閉じるキーワード（`Closes #N`・`Fixes #N`・`Resolves #N` など）が指す Issue だけを、PR が閉じる Issue とする。公式の MCP の `issue_read` で、それも読む。本文は `get`、コメントは `get_comments` で読む。

読んだ Issue のコメントから、計画のコメントを探す。計画のコメントは `## Story` と `## Rules` の 2 つの見出しを持つ。複数あれば、新しい方を使う。Issue が複数あれば、Issue ごとに探す。

閉じる Issue が無いときと、計画のコメントが見つからないときは、計画と照らす手順を飛ばしてレビューを続ける。

前の自動レビューの `review-findings` と、書き手が対応を書いたコメント（`## Resolution`）は、次のコマンドで読む。PR のコメントにはシナリオのテストのログもあるので、`## Findings` か `## Resolution` で始まるコメントだけを出力する。`review-findings` があれば、この実行は 2 巡目以降になる。

```bash
gh pr view <PR番号> --repo <owner/repo> --json comments --jq '.comments[] | select(.body | test("\\A\\s*## (Findings|Resolution)")) | .body'
```

### Step 2: 前回のレビューの確認（2 巡目以降）

前の巡目の F-NN を、前の `review-findings` と、`get_review_comments` で読んだスレッドから集める。スレッドは、先頭コメントが `**F-NN**` で始まるものにする。集めた F-NN のうち、スレッドが未解決のものと、インラインでないものを、今の diff で確かめる。

- F-NN ごとに、修正されたか・修正されていないかを決める
- 修正されたかは指摘の要旨と今のコードで判断する

1 巡目はこの Step を飛ばす。

### Step 3: diff をレビュー

Step 1 の情報で、main が diff をレビューする。視点・返し方・調べ方は [レビューの視点](references/review-viewpoints.md) に従う。Step 1 で main が計画のコメントを読めたときは、その参照の「計画と照らす」にも従う。

前の指摘と同じ趣旨のものは、Step 2 の結果に含める。

### Step 4: 指摘の番号付けと投稿

新しい指摘と、まだ番号の無い外部レビューコメントに、F-NN の続きの番号を付与する。1 巡目は `F-01` から付与する。2 巡目以降は前の `review-findings` とスレッドにある最大の番号の次から付与する。番号は PR の中の通し番号にし、付与し直さない。

投稿先は次のとおり。外部レビュアーの指摘は `review-findings` の `### ほかのレビュアーの指摘` の節に、F-NN を元スレッドへのリンクにして並べる。

| レビューの指摘 | 投稿先 |
|---|---|
| diff 内の行を指定できる | インラインコメント |
| それ以外（ファイル単位・PR 本文・欠落・diff 外・横断的な設計） | `review-findings` の General 節 |

#### インラインコメント

action に同梱の MCP ツール `create_inline_comment` で、1 件ずつ投稿する。`confirmed` は `true` にする。投稿が拒否されたら、その F-NN を General 節へ回す。

本文は `**F-NN** [視点の印]` で始める。印は `[tech]`・`[scenario]` のどれかにする。外部のレビュアーの指摘には印を付けない。プレースホルダの `<...>` とチェックボックス記法の代わりに、実際の値と通常の箇条書きを書く。型や比較の記法はバッククォートで囲む。

#### `review-findings` を投稿

テンプレートを取得し、ガイドに従って書いて投稿する。General にはインラインにできなかった指摘だけを書く。指摘が 0 件でも、0 件の文言で投稿する。

2 巡目以降は、Step 2 で確認した前の巡目の F-NN を `### 前回の指摘` の節に並べる。

- F-NN は前のスレッドのコメントへのリンクにする。URL は `get_review_comments` の行コメントの `html_url` から取得する
- 修正されたものは「修正済み」、修正されていないものは「未修正」と書く

1. pecot-workflow の MCP サーバの resource `pecot-template://comment/review-findings` を読み、ガイドを読む
2. このワークフローにはファイルを書く許可が無いので、本文を直接書く
3. 本文をこの PR の `owner`・`repo`・`issue_number` と一緒に、pecot-workflow の MCP ツール `issue_comment_check` に渡す。通ったら、公式の MCP の `add_issue_comment` で投稿する

投稿したら終わる。このスキルの仕事は指摘の投稿までとする。
