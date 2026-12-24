# GitHub に公式の MCP で書く

Step 2 と Step 3 で、Epic と後続の Issue にコメントを投稿するときに読む。

スキルは GitHub の公式の MCP のツールで読み書きする。値を書き込む前に、pecot-workflow のチェックのツールに通す。
チェックのツールは書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を受け取り、pecot の決まりに合うかを返す。`problems` が空なら、同じ値をそのまま書き込みのツールに渡す。

| 書くもの | 事前のチェック | 書き込み手段 |
|---|---|---|
| コメント | `issue_comment_check` | `add_issue_comment`・`update_issue_comment` |

公式のツールはつなぎ先（claude.ai のコネクタ・手元の MCP サーバ・pecot-actions のワークフローのサーバ）で接続の名前が違っても、ツール名で指す。
公式のツールが無い、または読み取りだけのときは、書き込まずに止める。利用者に、GitHub の公式の MCP サーバを書き込みのできる形でつなぐよう伝える。つなぎ方は [公式の MCP をつなぐ](#公式の-mcp-をつなぐ) にある。

## コメントを書く

1. resource `pecot-template://comment/<名前>` を写して本文を書く
2. `issue_comment_check` に通す
3. コメントを初めて投稿するときは `add_issue_comment`、更新するときは `update_issue_comment` を使う。初めて投稿したら、結果の `id` を、ファイルの `comment_id` に書いておく

## 公式の MCP をつなぐ

GitHub は公式の MCP サーバ（github-mcp-server）のツールで読み書きする。スキルは公式のツールをツール名（`issue_read`・`issue_write` など）で指す。

### 使う toolset と features

- 前提のツール（`issue_dependency_read`・`issue_dependency_write`）は、features の `issue_dependencies` で有効にする
- `issue_write` が書かずに、呼び出しを入力の画面へ回さないよう、features に `mcp_apps_disable_form_deferral` も足す
- `list_*` の結果をチェックのツールに渡せるよう、insiders のモードでなく通常のモードでつなぐ。insiders のモードは `list_*` の結果を CSV のテキストにする
- 既定の toolset のほかに、次の toolset を使う
  - `projects`: ボードを読み書きする（`projects_list`・`projects_write` など）
  - `actions`: github-ops を起動して結果を読む（`actions_run_trigger`・`get_job_logs` など）

### サーバをつなぐ

リモートのサーバは全部の toolset を開く次の URL 1 本でつなぐ。手元のサーバは `--toolsets all` と、同じ値の `--features` を渡す。

- `https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral`

### 書き込みができない場合

公式のツールが無い、または読み取りだけでつながっているときは、書かずに中断する。利用者に、上の形で書き込みのできるサーバをつなぐよう伝える。
