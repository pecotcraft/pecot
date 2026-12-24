# GitHub に公式の MCP と github-ops で書く

Step 4 の分解タスクの作成と、作業の開始で読む。

Issue とブランチを書き込む前に、書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を、pecot-workflow のチェックのツールに渡す。`problems` が空なら、同じ値を書き込みのツールに渡す。
公式のツールは、接続の名前が違っても、ツール名で指す。

## Issue を作る

1. resource `pecot-template://issue/<名前>` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める
2. 書き込む値に関わるものだけを読む

   | 取得する情報 | 公式のツール |
   |---|---|
   | ボードの owner と番号 | pecot-workflow の `project_list` |
   | 親 Epic と sub-issue の題 | `issue_read`（`get`・`get_sub_issues`） |
   | ボードのフィールドと Issue type | `projects_list`（`list_project_fields`）・`list_issue_fields`・`list_issue_types` |
   | 担当者に指定できるユーザー | `list_repository_collaborators` |

3. `issue_check` に、`method: create`、frontmatter の値と本文、読んだ結果を渡す。外れた項目は、直して通し直す
4. 次の順に書き込む
   1. `issue_write`（`create`）。親の `parent_*` も渡す。結果に `issue` が無ければ止まる
   2. `issue_fields` を渡すときは `parent_*` を渡せないので、作った後に `sub_issue_write`（`add`）で親に付ける。`sub_issue_id` は結果の `issue.id`
   3. `projects_write` の `add_project_item` でボードに足し、`project_fields` を 1 つずつ `update_project_item` で書く
5. 担当を設定したときは `issue_read`（`get`）で読み直し、残らなかった人を利用者に伝える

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
   - `branch` は、SKILL.md の Step 4 で決める。前のセッションで作ったブランチがあれば、その名前にする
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

commit と push は、Issue に紐づくブランチで行う。push は、最初の工程の承認のカードに push するブランチを書き、その承認を得てから行う。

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
