# GitHub に公式の MCP と github-ops で書く

Step 3 の PR の作成と、画像の添付・Markdown の描画で読む。

値を書き込む前に、書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を、pecot-workflow のチェックのツールに渡す。`problems` が空なら、同じ値を書き込みのツールに渡す。
公式のツールは、接続の名前が違っても、ツール名で指す。

## PR の作成と更新

1. resource `pecot-template://pr/create` の写しの frontmatter と本文を埋める。`base` は、`session_show` の `baseBranch` から remote の名前と `/` を除いたブランチにする
2. head のブランチ名の末尾の番号の Issue を `issue_read`（`get`）で読む。スタックしたブランチでは、親の PR も `list_pull_requests`（`head: <owner>:<base>`・`state: all`）で読む
3. `pr_check` に、`method: create`・frontmatter の値・`body`・`reads` を渡す。外れた項目は直して通し直す
   - `base-mismatch` は `candidates` のブランチに直す
   - 親の PR が開いていないときと `head-issue` は、利用者に示して止まる
4. 通した値を `create_pull_request` に渡す
5. スタックしたブランチでは、[github-ops](#github-ops-で書く) の `stack-register` で、作った PR（`pr`）を親の PR（`parent_pr`）のスタックに登録する
6. [ステータスを変更する](#ステータスを変更する) の手順で、カードを `In Review` へ動かす

書き換えは、`pull_request_read`（`get`）で PR を読み、`pr_check`（`method: update`）に通してから `update_pull_request` で行う。

## ステータスを変更する

1. pecot-workflow の `project_list` で、ボードの owner と番号を読む。`projects_list` で、欄（`list_project_fields`）と Issue のカード（`list_project_items`）を読む
2. `board_check` に、`update_project_item` に渡すのと同じ値と、読んだ結果を渡す
3. `projects_write` の `update_project_item` で書き込む。カードが無ければ、先に `add_project_item` で足す

## github-ops で書く

公式の MCP に書き込みのツールが無い操作は、リポの `pecot-github-ops.yml` で行う。このスキルが使う operation は `stack-register`。params と結果の形は https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

1. `actions_run_trigger`（`run_workflow`）で、`workflow_id` に `pecot-github-ops.yml`、`ref` に既定のブランチを指定して起動する。`inputs` は `operation`・`request_id`（起動ごとに一意の短い値）・`params`（JSON の文字列）
2. `actions_list`（`list_workflow_runs`）で、名前が `pecot github-ops <operation> <request_id>` の実行を探す。`actions_get`（`get_workflow_run`）で、終わるまで読み直す
3. `get_job_logs` で、`PECOT_RESULT` で始まる行の JSON を読む。`"ok": true` なら `result` を次の手順に渡す

次のときは、実行の URL と `error` を利用者に示して止まる。

- `"ok": false`。`invalid-input` は params を直して起動し直す。`github-auth` は、`pecot-github-ops.yml` の先頭のコメントにある App の鍵と権限を確かめるよう伝える。`order-conflict` は、`message` の PR の並びを利用者に示し、直し方を決めてもらう
- 起動から 10 分たっても終わらない
- 実行が見つからない、または起動を 422 で断られた。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`github-api` の 5xx では、書き込みが済んでいることがある。`pull_request_read` の子 PR の `base` で確かめ、書けていなければ同じ params で起動し直す。

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まり、利用者に次の形でつなぐよう伝える。

- リモートのサーバは、次の URL にする

  ```text
  https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
  ```

- 手元のサーバは、`--toolsets all` と、URL と同じ値の `--features` を指定する
- 通常のモードでつなぐ。insiders のモードでは `list_*` の結果が CSV になり、チェックのツールに渡せない
