---
name: w-pr-review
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
このスキルはボードの設定を使わないので、引数の `project=<名前>` は読み飛ばす。

このワークフローには、質問に答える人がいない。PR への投稿は、このスキルを起動したワークフローが許可している。レート制限のエラーが返ったときを除き、`review-findings` を投稿してからレビューを終了する。

- `gh` か MCP のツールが `rate limit` を含む GitHub のエラーを返したら、PR に何も投稿せずに、その時点でレビューを終了する。GitHub は、レート制限の解除まで、次の要求の送信を禁止している。レビューが停止したことは、ワークフローの実行の失敗で PR の作成者に伝わる
- diff の一部しか読めなかったときは、読んだ範囲の結果と、読んでいないファイルを記載して投稿する。PR の作成者は、その記載で、レビューが済んでいない範囲を判断する
- 判断に迷う事項は、`review-findings` に記載する
- `CLAUDE.md` などの決まりが指定するスキルの実行を拒否されたら、そのスキルを使用せずにレビューを続行する

### Step 1: PR 情報を取得

公式の MCP の `pull_request_read` で、引数の PR と既存のレビューを読む。PR は `get`、レビューは `get_reviews`、行コメントのスレッドは `get_review_comments` で読む。

変更されたファイルの一覧と diff は、次のコマンドで読む。一覧は、diff を読んでいないファイルの特定に、Step 4 で使用する。

```bash
gh pr diff <PR番号> --repo <owner/repo> --name-only
gh pr diff <PR番号> --repo <owner/repo>
```

長い diff はファイルに保存される。保存されたファイルは、`Read` の `offset` を進めながら、最後の行まで読む。
diff が大きすぎて `gh pr diff` が失敗したら、一覧と diff を、公式の MCP の `pull_request_read`（`get_files`）の全ページから読む。

PR の本文の閉じるキーワード（`Closes #N`・`Fixes #N`・`Resolves #N` など）が指す Issue を、読む。公式の MCP の `issue_read`（`get`・`get_comments`）を使う。
コメントに `## Story` と `## Rules` の 2 つの見出しがあれば、Issue ごとに最も新しいものを計画とする。

前の自動レビューの `review-findings` と、書き手が対応を書いたコメント（`## Resolution`）は、次のコマンドで読む。PR のコメントにはシナリオのテストのログもあるので、`## Findings` か `## Resolution` で始まるコメントだけを出力する。`review-findings` があれば、この実行は 2 巡目以降になる。

```bash
gh pr view <PR番号> --repo <owner/repo> --json comments --jq '.comments[] | select(.body | test("\\A\\s*## (Findings|Resolution)")) | .body'
```

### Step 2: 前回のレビューの確認（2 巡目以降）

前の巡目の F-NN を、前の `review-findings` と、`get_review_comments` で読んだスレッドから集める。スレッドは、先頭コメントが `**F-NN**` で始まるものにする。集めた F-NN のうち、スレッドが未解決のものと、インラインでないものについて、修正されたかを、指摘の要旨と今のコードから決める。

1 巡目はこの Step を飛ばす。

### Step 3: diff をレビュー

main が、[レビューの視点](references/review-viewpoints.md) に従って diff をレビューする。計画が見つからなかったときは、「計画と照らす」の節を飛ばす。

前の指摘と同じ趣旨のものは、Step 2 の結果に含める。

### Step 4: 指摘の番号付けと投稿

新しい指摘と、まだ番号の無い外部のレビュアーの指摘に、F-NN を付与する。1 巡目は `F-01` から、2 巡目以降は、前の `review-findings` とスレッドにある最大の番号の次から付与する。付与した番号は変えない。

| レビューの指摘 | 投稿先 |
|---|---|
| diff 内の行を指定できる | インラインコメント |
| それ以外（ファイル単位・PR 本文・欠落・diff 外・横断的な設計） | `review-findings` の General 節 |
| 外部のレビュアーの指摘 | `review-findings` の `### ほかのレビュアーの指摘` の節 |

#### インラインコメント

action に同梱の MCP ツール `create_inline_comment` で、1 件ずつ投稿する。`confirmed` は `true` にする。投稿が拒否されたら、その F-NN を General 節へ回す。

本文は `**F-NN** [視点の印]` で始める。印は `[tech]`・`[scenario]` のどれかにする。外部のレビュアーの指摘には印を付けない。プレースホルダの `<...>` とチェックボックス記法の代わりに、実際の値と通常の箇条書きを書く。型や比較の記法はバッククォートで囲む。

#### `review-findings` を投稿

pecot-workflow の MCP サーバの resource `pecot-template://comment/review-findings` を読み、ガイドに従って本文を書く。このワークフローにはファイルを書く許可が無いので、本文は公式の MCP の `add_issue_comment` に直接渡す。
指摘が 0 件でも投稿する。2 巡目以降は、Step 2 の結果を `### 前回の指摘` の節に並べる。

Step 1 の一覧に、diff を読んでいないファイルが残っていても投稿する。`### 読んでいないファイル` の節に、1 行に 1 ファイルずつ、残ったファイルのパスをすべて記載する。diff の一部だけを読んだファイルと、`get_files` の結果に diff が無いファイルも含める。
