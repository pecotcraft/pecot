# GitHub に公式の MCP と github-ops で書く

Step 1 でボードに無い列を足すときと、Step 7 で Epic を起票するときに読む。

値を書き込む前に、書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を、pecot-workflow のチェックのツールに渡す。`problems` が空なら、同じ値を書き込みのツールに渡す。
公式のツールは、接続の名前が違っても、ツール名で指す。

## Issue を作る

1. resource `pecot-template://issue/<名前>` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める
2. 書き込む値に関わるものだけを読む

   | 取得する情報 | 公式のツール |
   |---|---|
   | ボードの owner と番号 | pecot-workflow の `project_list` |
   | ボードのフィールドと Issue type | `projects_list`（`list_project_fields`）・`list_issue_fields`・`list_issue_types` |
   | 担当者に指定できるユーザー | `list_repository_collaborators` |

3. `issue_check` に、`method: create`、frontmatter の値と本文、読んだ結果を渡す。外れた項目は、直して通し直す
4. 次の順に書き込む
   1. `issue_write`（`create`）。結果に `issue` が無ければ止まる
   2. `projects_write` の `add_project_item` でボードに足し、`project_fields` を 1 つずつ `update_project_item` で書く
5. 担当を設定したときは `issue_read`（`get`）で読み直し、残らなかった人を利用者に伝える

## ボードのフィールドを追加・修正する

1. `projects_list`（`list_project_fields`）で、ボードの欄を読む
2. pecot-workflow の `project_check` に、`method: "fields"`・`owner`・`project`（ボードの番号）・`reads.fields` を渡す。`pecot-lane` を使うボードでは `lanes` も渡す
3. `problems` の欄と選択肢を `project-fields` の `changes` の形にして、`problems` が空になるまで通し直す
4. [github-ops](#github-ops-で書く) の `project-fields` を、`params` に `project` と `changes` を指定して起動する
5. 欄を読み直して `project_activate` に渡す

## github-ops で書く

公式の MCP に書き込みのツールが無い操作は、リポの `pecot-github-ops.yml` で行う。このスキルが使う operation は `project-fields`。params と結果の形は https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

1. `actions_run_trigger`（`run_workflow`）で、`workflow_id` に `pecot-github-ops.yml`、`ref` に既定のブランチを指定して起動する。`inputs` は `operation`・`request_id`（起動ごとに一意の短い値）・`params`（JSON の文字列）
2. `actions_list`（`list_workflow_runs`）で、名前が `pecot github-ops <operation> <request_id>` の実行を探す。`actions_get`（`get_workflow_run`）で、終わるまで読み直す
3. `get_job_logs` で、`PECOT_RESULT` で始まる行の JSON を読む。`"ok": true` なら `result` を次の手順に渡す

次のときは、実行の URL と `error` を利用者に示して止まる。

- `"ok": false`。`invalid-input` は params を直して `project_check` に通し、起動し直す。`github-auth` は、`pecot-github-ops.yml` の先頭のコメントにある App の鍵と権限を確かめるよう伝える
- 起動から 10 分たっても終わらない
- 実行が見つからない、または起動を 422 で断られた。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`github-api` の 5xx では、書き込みが済んでいることがある。`projects_list`（`list_project_fields`）で確かめ、書けていなければ同じ params で起動し直す。

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まり、利用者に次の形でつなぐよう伝える。

- リモートのサーバは、次の URL にする

  ```text
  https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
  ```

- 手元のサーバは、`--toolsets all` と、URL と同じ値の `--features` を指定する
- 通常のモードでつなぐ。insiders のモードでは `list_*` の結果が CSV になり、チェックのツールに渡せない
