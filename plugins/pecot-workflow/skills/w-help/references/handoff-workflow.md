# 引き継ぎのワークフロー

w-onboarding の Step 5 で引き継ぎを導入するときと、w-help の Step 2 で運用の質問へ回答するときに読む。

PR がマージされると、GitHub Actions の上で w-handoff を回し、マージした結果を Epic と後続の Issue にコメントとして投稿するテンプレートです。導入するかどうかは任意です。w-handoff はこのテンプレートからだけ起動します。

## 目次

- [コメントの書き手](#コメントの書き手)
- [前提条件](#前提条件)
- [導入](#導入)
- [起動のトリガー](#起動のトリガー)
- [権限](#権限)
- [運用](#運用)

## コメントの書き手

マージの後の 2 つのコメントは、このテンプレートだけが投稿します。PR を作成したセッション（w-pr の待ち受け、w-active などの取りこぼしの片付け）が行うのは、手元の片付けと `session_finish` です。

| コメント | 投稿先 | コメントを投稿するとき |
|---|---|---|
| merge-diff | PR が閉じた Issue の親 Epic | 親 Epic があるとき。計画どおりでも投稿する |
| precede-notify | 親 Epic の OPEN のサブタスク | speckit 由来のタスクで、後続に影響する変更があるとき |

PR が閉じた Issue は、PR の closing issues と、head ブランチの名前の末尾の `/<番号>` から求めます。

- 通知先は、PR が閉じた Issue を blocked by で待つサブタスクにする。無ければ、ほかの OPEN のサブタスクから選ぶ
- テンプレートを導入したリポだけに、2 つのコメントが付く。Issue のクローズとブランチの削除は、コメントと別に行われる
- 実行が失敗したときは、再実行で書き直す。コメントが無くても、ボードの列と Issue の状態は変わらない

## 前提条件

- pecot-workflow の MCP ツール `workflow_install` と `workflow_doctor` を呼べること
- リポが github.com にあること。GHES は未確認
- `.pecot/config/projects/<設定名>.json` が既定のブランチに入っていること。手順は「ボードを自動で修正するワークフロー」の「設定の JSON を既定ブランチに置く」にある
- 親 Epic・後続の Issue がテンプレートを導入するリポにあること。テンプレートの token はそのリポにしかコメントを投稿できない

## 導入

認証には「自動レビューのワークフロー」の secret・変数をそのまま使います。自動レビューを導入したリポではテンプレートを導入するだけで動きます。

Claude の GitHub App は使いません。実行の `GITHUB_TOKEN` を claude-code-action に渡します。投稿者は github-ops の鍵（`PECOT_AGENT_APP_*`）を登録しても `github-actions[bot]` のままです。

### 1. テンプレートを導入する

pecot-workflow の MCP ツール `workflow_install`（`name: "handoff"`）で、テンプレートをリポに書き出します。

- テンプレート: `${CLAUDE_PLUGIN_ROOT}/cli/templates/workflow/pecot-handoff.yml`
- 置き先: 利用者のリポの `.github/workflows/pecot-handoff.yml`
- 既にファイルがあると止まる。更新は `force: true` で上書きする

### 2. 認証をそろえる

自動レビューのワークフローの「導入」の 3 の手順と同じです。

- secret `CLAUDE_CODE_OAUTH_TOKEN` を登録する。API の利用料を支払うときは、Workload Identity Federation の 4 つの変数を登録する

### 3. 確かめる

pecot-workflow の MCP ツール `workflow_doctor`（`name: "handoff"`）で、テンプレートと設定がそろっているかを確かめます。確認する項目と読み方は、自動レビューと同じです。Claude の GitHub App の項目を除いたものが出ます。

### 4. 既定のブランチへ反映する

テンプレートをコミットし、既定のブランチへ反映します。テンプレートを反映した後にマージした PR から動きます。

## 起動のトリガー

`pull_request` の `closed` の契機で、次の 3 つがそろうときだけ実行されます。

- PR がマージされた（マージせずに閉じた PR は対象外）
- head が同じリポのブランチ（fork の PR は対象外）
- PR を作ったのが人（bot は対象外）

merge queue が PR をマージしたときも動きます。

GitHub は、`pull_request` の契機で、PR を base のブランチにマージした状態のテンプレートを実行します。テンプレートは PR のコードを checkout せず、設定の JSON のある既定のブランチだけを読みます。PR の変更は `gh pr diff` で読みます。
公開リポでも既定の設定のままテンプレートを実行できるよう、`pull_request_target` は使いません。GitHub は、公開リポの `pull_request_target` の実行を既定で禁止します。

## 権限

| 項目 | 中身 |
|---|---|
| job の権限 | `contents: read`・`issues: write`・`pull-requests: read`・`id-token: write` |
| コメントを投稿する token | 実行の `GITHUB_TOKEN`（`github-actions[bot]`） |
| 許可するツール | `Read`・`issue_comment_check`・`mcp__github-official__pull_request_read`・`mcp__github-official__issue_read`・`mcp__github-official__issue_dependency_read`・`mcp__github-official__add_issue_comment`・`mcp__github-official__update_issue_comment`・`gh pr diff`・`gh pr view` |
| 拒否するツール | `Edit`・`Write`・`NotebookEdit`・`AskUserQuestion`・`Agent`・`WebFetch`・`WebSearch`・`git clone`・`/proc` の `Read` |

`id-token` は、Workload Identity Federation だけが使います。

w-handoff の書き込みはコメントだけです。コメントは `issue_comment_check` に通してから、公式の MCP の `add_issue_comment` で投稿します。

## 運用

### 設定値

リポの変数に登録すると、テンプレートの既定値より優先します。

| 変数 | 既定値 | 意味 |
|---|---|---|
| `PECOT_HANDOFF_MODEL` | `opus` | 使うモデル。別名か、完全な名前で指定する |
| `PECOT_HANDOFF_EFFORT` | `medium` | effort の段階。`low`・`medium`・`high`・`xhigh`・`max` のどれか |
| `PECOT_HANDOFF_MAX_TURNS` | `30` | main のターンの上限 |
| `PECOT_HANDOFF_TIMEOUT_MINUTES` | `20` | job の時間の上限。分 |
| `PECOT_HANDOFF_PROJECT` | 空 | 使うプロジェクトの設定の名前。`.pecot/config/projects/` のファイル名から `.json` を除いて指定する |

`PECOT_HANDOFF_PROJECT` は、リポが 2 つ以上のプロジェクトの設定に入っているときに登録します。

### 再実行

Actions の画面で実行をやり直すと、コメントをもう一度投稿します。前のコメントは残り、同じ Epic に 2 つ並びます。要らない方は画面で削除します。

### 実行の記録

run の Summary に、使われたモデルと effort、呼んだツール、拒まれた呼び出しが出ます。出し方は自動レビューの「実行の記録」と同じです。表の見出しは `Handoff run` です。

### テンプレートを更新する

テンプレートの 1 行目の版の目印で、導入したテンプレートが古いかを確かめます。`workflow_install` の `check: true` と `workflow_doctor` が版を比べます。上書きは `workflow_install` に `force: true` を付けます。
action の版だけを変えたテンプレートは、目印の版を据え置きます。
`.github/dependabot.yml` に `github-actions` の ecosystem があれば、導入した写しの action の版は利用者の Dependabot が上げます。
無ければ、`workflow_doctor` は古い action の版を知らせないので、`workflow_install` の `force: true` で置き直します。
