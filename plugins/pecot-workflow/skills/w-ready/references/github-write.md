# GitHub に公式の MCP で書く

Step 4 の起票と、既存の Issue に前提を付けるときに読む。

スキルは GitHub の公式の MCP のツールで読み書きする。値を書き込む前に、pecot-workflow のチェックのツールに通す。
チェックのツールは書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を受け取り、pecot の決まりに合うかを返す。`problems` が空なら、同じ値をそのまま書き込みのツールに渡す。

| 書くもの | 事前のチェック | 書き込み手段 |
|---|---|---|
| Issue の作成・書き換え | `issue_check` | `issue_write` |
| 親 Epic | `issue_check`（作成と一緒に） | `issue_write` の `parent_*`、または `sub_issue_write` |
| 前提条件の設定（blocked by） | `issue_check`（作成と一緒に）、`issue_dependency_check`（作成の後） | `issue_dependency_write` |
| ボードのフィールド（作成時のフィールド・`pecot-lane` など） | `issue_check` | `projects_write` |
| 前提条件の追加・削除に伴う変更 | `issue_dependency_check` | `projects_write` |

公式のツールはつなぎ先（claude.ai のコネクタ・手元の MCP サーバ・pecot-actions のワークフローのサーバ）で接続の名前が違っても、ツール名で指す。
公式のツールが無い、または読み取りだけのときは、書き込まずに止める。利用者に、GitHub の公式の MCP サーバを書き込みのできる形でつなぐよう伝える。つなぎ方は [公式の MCP をつなぐ](#公式の-mcp-をつなぐ) にある。

## Issue を作る

1. テンプレートを読む。pecot-workflow の MCP サーバの resource `pecot-template://issue/<名前>` を `.pecot/tmp/output/` に写す。frontmatter と本文を埋める。frontmatter の鍵は書き込む公式のツールの引数の名前になっている
2. 決まりに要るものを読む。書き込む値に関わるものだけを読む

   | 取得する情報 | 公式のツール |
   |---|---|
   | ボードの owner と番号 | pecot-workflow の `project_list` |
   | 親 Epic と、その sub-issue のタイトル（タイトルの番号） | `issue_read`（`get`・`get_sub_issues`） |
   | 前提の Issue の状態と、閉じる PR | `issue_read`（`get`） |
   | 前提の前提（循環） | `issue_dependency_read`（`get_blocked_by`） |
   | ボードのカード（親・前提条件） | `projects_list`（`list_project_items`。query は `repo:<owner/repo> is:issue <番号>`） |
   | ボードのフィールドと Issue type の定義 | `projects_list`（`list_project_fields`）・`list_issue_fields`・`list_issue_types` |
   | 担当者に指定できるユーザー | `list_repository_collaborators` |

3. `issue_check` に、`method: create`、frontmatter の値と本文、読んだ結果を渡す。外れた項目が返ったら、直して通し直す
4. 通した値で書き込む。順は次のとおり
   1. `issue_write`（`create`）。`issue_fields` が無ければ、親の `parent_*` も渡す。結果に `issue` が無ければ作れていないので、そこで止まる
   2. `issue_fields` があったときだけ、`sub_issue_write`（`add`）で親の sub-issue に追加する。`sub_issue_id` は、`issue_write` の結果の `issue.id`
   3. `blocked_by` の前提ごとに、`issue_dependency_write`（`add`・`type: blocked_by`）
   4. `projects_write` の `add_project_item` でボードに足し、`project_fields` を 1 つずつ `update_project_item` で書き込む
5. 担当を設定したときは、`issue_read`（`get`）で担当が残ったかを確かめる。残らなかった人は利用者に伝える

Issue を一括で作るとき（w-issueize）は、全部の Issue を 1 回の `issue_check` に通してから、1 件ずつ書き込む。作成した Issue の番号で、後の Issue の本文の `{{issue:<key>}}` と `blocked_by` の key を置き換えてから書き込む。

## 前提を付け外しする

1. `issue_dependency_check` に、`issue_dependency_write` に渡すのと同じ値と、前提の種類（`wait`）を渡す
2. `issue_dependency_write` で追加する・削除する
3. 結果に `body` があれば、それが `## Waits for merge` の節を直した本文なので、`issue_check`（`update`）に通して `issue_write`（`update`）で書き込む
4. 結果の `expected_status` があれば、`projects_write` でカードの列をその値に書き込む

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
