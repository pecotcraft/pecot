# GitHub に公式の MCP と github-ops で書く

Step 3 のブランチ作成と、Step 10・11 のカードの移動で読む。

公式のツールは、接続の名前が違っても、ツール名で指す。

## ステータスを変更する

1. ボードの owner と番号を pecot-workflow の `project_list` で読む。結果が 2 件以上なら、`.pecot/config/projects/<name>.json` の `repositories` に Issue のリポジトリがあるボードを使う。1 つに決まらなければ、書き込まずに、候補を利用者に示して止まる
2. `projects_write` の `update_project_item` で書き込む。Issue は `item_owner`・`item_repo`・`issue_number` で指定する。`updated_field` は `{"name": "pecot-status", "value": "Active"}` のように、欄と選択肢の名前で指定する
3. エラーが返ったら、次の表のとおりに進む

   | エラー | 進め方 |
   |---|---|
   | Issue のカードがボードに無い（`item_not_in_project`） | 1 で選んだボードに `add_project_item` で追加し、2 と同じ値でもう一度書き込む |
   | `Status` の選択肢がボードに無い（`option_not_found`） | 変更せずに、次の作業へ進む |
   | ほかのエラー | エラーの内容を利用者に示して止まる |

## 作業を始める

1. `issue_read`（`get`）で作業の Issue と前提の Issue を、`issue_dependency_read`（`get_blocked_by`）で作業の Issue の前提を読む
2. `branch_check` に、`owner`・`repo`・`issue`・`branch` と、読んだ結果を渡す
   - `branch` は、SKILL.md の「ブランチ名の決め方」で決める。前のセッションで作ったブランチがあれば、その名前にする
   - `base` は省いて通し、`problems` の `candidates` の値を `base` にして通し直す
   - ほかの `problems` が返ったら、利用者に示して止まる。`message` にある操作をするかは利用者が決める
3. セッションの git の決まりが push 先のブランチを決めているときは、push 先の名前のブランチを次の順に確かめる。確かめのコマンドが失敗したときも、利用者に示して止まる
   1. `git ls-remote --exit-code origin refs/heads/<push 先>`。終了コードが 2 なら remote に無い
   2. 手元にあれば、`git fetch origin <base>` を実行する。`git rev-list --count FETCH_HEAD..refs/heads/<push 先>` で commit を数える
   3. remote にあるか、commit が 1 つ以上あれば、利用者に示して止まる
   4. どちらも無ければ、手元のブランチを削除し（そのブランチにいれば、先に `git switch --detach`）、`git fetch --prune origin` を実行する
4. [github-ops](#github-ops-で書く) の `link-branch` でブランチを作る。`github-not-found` が返ったら、利用者に示して止まり、1 からやり直す
5. `session_start` に、`issue_ref` と Issue の題（`title`）を渡す。`link-branch` の結果の `base`・`sha` と、`branch_check` が返した `stacked_on` も渡す
   - `reads.pull_requests` に、今のブランチの PR（`list_pull_requests` の `head: <owner>:<今のブランチ>`・`state: all`）を渡す
6. [ステータスを変更する](#ステータスを変更する) の手順で、カードを `Active` へ動かす

commit と push は、Issue に紐づくブランチで行う。push は、Step 10 の承認のカードに push するブランチを書き、その承認を得てから行う。

## 計画の承認の後の Status

1. `issue_read`（`get`）で Issue を読み直す
2. `closed_by_pull_requests` に `OPEN` の PR があれば `In Progress`、無ければ `Todo` にする。`closed_by_pull_requests` が無いときと、`total_count` が `references` の件数より多いときは、`list_pull_requests` で確かめる
   - `head` は `<owner>:<Issue に紐づくブランチ>`、`state` は `open` にする
3. [ステータスを変更する](#ステータスを変更する) の手順で書き込む

## github-ops で書く

公式の MCP に書き込みのツールが無い操作は、リポの `pecot-github-ops.yml` で行う。このスキルが使う operation は `link-branch`。params と結果の形は https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

1. `actions_run_trigger`（`run_workflow`）で、`workflow_id` に `pecot-github-ops.yml`、`ref` に既定のブランチを指定して起動する。`inputs` は `operation`・`request_id`（起動ごとに一意の短い値）・`params`（JSON の文字列）
2. `actions_list`（`list_workflow_runs`）で、名前が `pecot github-ops <operation> <request_id>` の実行を探す。`actions_get`（`get_workflow_run`）で、終わるまで読み直す
3. `get_job_logs` で、`PECOT_RESULT` で始まる行の JSON を読む。`"ok": true` なら `result` を次の手順に渡す

次のときは、実行の URL と `error` を利用者に示して止まる。

- `"ok": false`。`invalid-input` は params を直して `branch_check` に通し、起動し直す。`github-auth` は、`pecot-github-ops.yml` の先頭のコメントにある App の鍵と権限を確かめるよう伝える
- 起動から 10 分たっても終わらない
- 実行が見つからない、または起動を 422 で断られた。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`github-api` の 5xx では、書き込みが済んでいることがある。`list_branches` で確かめ、書けていなければ同じ params で起動し直す。

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まり、利用者に次の形でつなぐよう伝える。

- リモートのサーバは、次の URL にする

  ```text
  https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
  ```

- 手元のサーバは、`--toolsets all` と、URL と同じ値の `--features` を指定する
- 通常のモードでつなぐ。insiders のモードでは `list_*` の結果が CSV になり、チェックのツールに渡せない
