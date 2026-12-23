# GitHub に公式の MCP と github-ops で書く

Step 1 でボードに無い列を足すときと、Step 7 で Epic を起票するときに読む。

- [Issue を作る](#issue-を作る)
- [ボードのフィールドを追加・修正する](#ボードのフィールドを追加修正する)
- [github-ops で書く](#github-ops-で書く)
- [公式の MCP をつなぐ](#公式の-mcp-をつなぐ)

スキルは GitHub の公式の MCP のツールで読み書きする。値を書き込む前に、pecot-workflow のチェックのツールに通す。
チェックのツールは書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を受け取り、pecot の決まりに合うかを返す。`problems` が空なら、同じ値をそのまま書き込みのツールに渡す。
公式の MCP に書き込みのツールが無い操作は、`pecot-github-ops.yml` の operation で書き込む。起動と結果の読み方は [github-ops で書く](#github-ops-で書く) にある。

| 書くもの | 事前のチェック | 書き込み手段 |
|---|---|---|
| Issue の作成・書き換え | `issue_check` | `issue_write` |
| 親 Epic | `issue_check`（作成と一緒に） | `issue_write` の `parent_*`、または `sub_issue_write` |
| 前提条件の設定（blocked by） | `issue_check`（作成と一緒に）、`issue_dependency_check`（作成の後） | `issue_dependency_write` |
| ボードのフィールド（作成時のフィールド・`pecot-lane` など） | `issue_check` | `projects_write` |
| ボードのフィールド | `project_check`（`fields`） | github-ops の `project-fields` |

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

## ボードのフィールドを追加・修正する

1. 公式の MCP の `projects_list`（`list_project_fields`）で、ボードの欄を読む
2. pecot-workflow の MCP ツール `project_check` に、読んだ欄（`reads.fields`）を渡す。`method: "fields"`・`owner`・`project`（ボードの番号）も渡す。`pecot-lane` を使うボードでは `lanes` も渡す
3. `problems` に挙がった欄と選択肢を、github-ops の `project-fields` の `changes` の形で組み立て、`changes` に指定して通し直す。`problems` が空になるまで繰り返す
4. github-ops の `project-fields` を、`params` に `project` と、通した `changes` を指定して起動する。手順は [github-ops で書く](#github-ops-で書く)
5. 欄を読み直し、pecot-workflow の MCP ツール `project_activate` に渡して、設定ファイルを読み直す

## github-ops で書く

公式の MCP に書く手が無い操作は、導入先のリポの `pecot-github-ops.yml` が 1 つずつ行う。スキルは公式の MCP の Actions のツールで起動し、job のログから結果を読んで先へ進む。

| operation | 使う場面 | 事前のチェック |
|---|---|---|
| `project-fields` | ボードの欄を作る・修正する | `project_check`（`fields`） |

operation ごとの params と返すものは、https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

### 起動して結果を読む

1. `request_id` を決める。同じ operation を何度起動しても見分けられる、短い一意の値にする
2. `actions_run_trigger`（`run_workflow`）で起動する
   - `workflow_id` は `pecot-github-ops.yml`、`ref` はリポの既定のブランチにする
   - `inputs` に `operation`・`request_id`・`params`（JSON の文字列）を渡す
3. `actions_list`（`list_workflow_runs`）で、実行の名前が `pecot github-ops <operation> <request_id>` のものを探す
4. `actions_get`（`get_workflow_run`）で、終わるまで読み直す
5. `get_job_logs` で job のログを読み、`PECOT_RESULT` で始まる行の JSON を抽出する。行の先頭に時刻が付いていれば、外して読む
6. JSON が `"ok": true` なら、`result` を次の手順に渡す

### 停止するとき

次のときは先へ進まず、実行の URL を利用者に示して止まる。

- JSON が `"ok": false`。`error.kind` と `error.message` も示す
- 起動から 10 分たっても終わらない
- 実行が見つからない。リポに `pecot-github-ops.yml` が無ければ、`workflow_install` で `pecot-github-ops.yml` を配置するよう伝える
- 起動を 422 で断られた。リポに配置した `pecot-github-ops.yml` が古く、`operation` の選択肢にその操作が無い。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`error.kind` ごとの直し方は次のとおり。

| `error.kind` | 修正方法 |
|---|---|
| `invalid-input` | params の形を修正する。先に通すチェックがある operation は、チェックに通し直す |
| `order-conflict` | スタックの順が合わない。`message` の PR の並びを利用者に示し、どう解消するかを決めてもらう |
| `github-auth` | App の variable と secret、App の権限を確かめるよう伝える。`pr-attach` では secret `PECOT_ATTACH_TOKEN` の PAT を確かめる。要るものは `pecot-github-ops.yml` の先頭のコメントにある |
| `github-api` | GitHub が断った。`message` を示す。5xx のときは、次の節に従ってやり直す |

### 再実行前の確認

GitHub が 5xx を返しても、書き込みが済んでいることがある。書き込みをやり直す前に、書いたものを読んで確かめる。

| operation | 取得する情報 |
|---|---|
| `project-fields`・`project-view` | `projects_list`（`list_project_fields`）・`projects_get` |

書けていれば、やり直さずに先へ進む。書けていなければ、同じ params で起動し直す。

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
