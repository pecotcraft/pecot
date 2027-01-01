# GitHub の操作

Step 3 の PR の作成と、PR の書き換えで読む。

PR を書き込む前に、書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を、pecot-workflow のチェックのツールに渡す。`problems` が空なら、同じ値を書き込みのツールに渡す。

## PR の作成と更新

1. resource `pecot-template://pr/create` の写しの frontmatter と本文を埋める。`base` は、`session_show` の `baseBranch` から remote の名前と `/` を除いたブランチにする
2. head のブランチ名の末尾の番号の Issue を `issue_read`（`get`）で読む。スタックしたブランチでは、親の PR も `list_pull_requests`（`head: <owner>:<base>`・`state: all`）で読む
3. `pr_check` に、`method: create`・frontmatter の値・`body`・`reads` を渡す。外れた項目は直して通し直す
   - `base-mismatch` は `candidates` のブランチに直す
   - 親の PR が開いていないときと `head-issue` は、利用者に示して止まる
4. 通した値を `create_pull_request` に渡す
5. スタックしたブランチでは、[Actions でスタックに登録する](#actions-でスタックに登録する) の手順で、作った PR（`pr`）を親の PR（`parent_pr`）のスタックに登録する
6. 下書きでない PR では、[カードを In Review に移動する](#カードを-in-review-に移動する) の手順に進む。下書きの PR では、カードを `Active` に残す

書き換えは、`pull_request_read`（`get`）で PR を読み、`pr_check`（`method: update`）に通してから `update_pull_request` で行う。

## カードを In Review に移動する

利用者がボードの `In Review` の列から、レビューできる PR のある Issue を見つけられるよう、下書きでない PR の Issue のカードを移動する。作業中の Issue が無い PR では、この手順を省く。
計画の Implementation に `同じ PR で閉じる Issue:` の行があれば、行にある Issue のカードも、同じ手順で移動する。

1. pecot-workflow の `project_list` に、`repo` として Issue のリポジトリを指定する。結果の `board` にある `owner` と `project_number` を、ボードの owner と番号にする。`board` が無ければ、カードを変更せずに、4 の「ほかのエラー」の行に従う。原因として、`warnings` の理由と対処方法を伝える
2. `projects_write` の `update_project_item` で書き込む。Issue は `item_owner`・`item_repo`・`issue_number` で指定する。`updated_field` は `{"name": "pecot-status", "value": "In Review"}` にする
3. 結果の `fields` で、`pecot-status` の値が `In Review` であることを確認する。値が異なるか、結果に無ければ、4 の「ほかのエラー」の行に従う
4. エラーが返ったら、次の表のとおりに進む

   | エラー | 進め方 |
   |---|---|
   | Issue のカードがボードに無い（`item_not_in_project`） | 1 で選んだボードに `add_project_item` で追加し、2 と同じ値でもう一度書き込む |
   | ほかのエラー（`In Review` の選択肢が無い `option_not_found` を含む） | カードを移動できなかったこと・その原因・PR の URL を利用者に伝えて、CI を待たずに止まる |

## Actions でスタックに登録する

公式の MCP にこの操作のツールが無いので、リポにある GitHub Actions のワークフロー `pecot-github-ops.yml` を起動して行う。
`operation` は `stack-register` にする。`params` と結果の形は https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

1. `actions_run_trigger`（`run_workflow`）で、`workflow_id` に `pecot-github-ops.yml`、`ref` に既定のブランチを指定して起動する。`inputs` は `operation`・`request_id`（起動ごとに一意の短い値）・`params`（JSON の文字列）
2. `actions_list`（`list_workflow_runs`、`resource_id` は `pecot-github-ops.yml`）で、実行の一覧を読む。名前が `pecot github-ops stack-register <request_id>` の実行を探す。`actions_get`（`get_workflow_run`）で、完了まで 30 秒以上の間隔で読み直す
   - 実行が見つからなければ、[GitHub が開始しない実行](#github-が開始しない実行) の手順に進む
3. `get_job_logs` で、`PECOT_RESULT` で始まる行の JSON を読む。`"ok": true` なら `result` を次の手順に渡す

次のときは、実行の URL と `error` を利用者に示して止まる。

- 開始された実行が、すべて `"ok": false` で完了した。`invalid-input` は params を直して起動し直す。`github-auth` は、`pecot-github-ops.yml` の先頭のコメントにある App の鍵と権限を確かめるよう伝える。`order-conflict` は、`message` の PR の並びを利用者に示し、直し方を決めてもらう
- `error` の `kind` が `github-rate-limit` になった。GitHub のレート制限が解除されるまで、起動し直しても同じ結果になる。`message` の `after` の後の時刻を、失敗した job を再実行できる時刻として利用者に伝える
- 最初の起動から 10 分が経過しても、開始された実行が完了しない
- 起動の要求が 404 か 422 で拒否された。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`github-api` の 5xx では、書き込みが済んでいることがある。`pull_request_read` の子 PR の `base` で確かめ、書けていなければ同じ params で起動し直す。

### GitHub が開始しない実行

GitHub は、起動の要求を受け付けて実行を作成した後、その実行をすぐに開始しないことがある。開始されていない実行は、名前が `pecot github-ops` だけで、`status` が `queued`、job が 0 件になる。

1. 一覧から、名前が `pecot github-ops` だけで、`created_at` が起動の時刻に最も近い実行を探し、ID と URL を記録する
2. `created_at` から 1 分が経過するまで待つ。`actions_get`（`get_workflow_run`）で `status` を、`actions_list`（`list_workflow_jobs`）で job の件数を読む。実行を特定できなければ、起動から 1 分が経過した後に、一覧をもう一度読む
3. `queued` で job が 0 件のままか、実行を特定できないままなら、新しい `request_id` と同じ `params` で起動し、1 に戻る。起動は合計 3 回までにする
4. 待つ間は、起動したすべての実行を 30 秒以上の間隔で読み直す。どれかに job が作成されたら、名前の `request_id` を読む
   - 起動した `request_id` のどれかと一致すれば、次の起動をせずに、その実行の完了を待つ。最初に `"ok": true` で完了した実行の `result` を使用する
   - どれとも一致しなければ、別の作業が起動した実行なので、記録から外す。一覧を読み直し、起動した `request_id` の名前の実行か、1 の実行を探す

3 回目の実行も 1 分間開始されなければ、次の 3 つを利用者に示して止まる。

- GitHub が実行を開始していないこと
- 起動したすべての実行の URL。特定できない実行は、特定できなかったこと
- 後から開始された実行が、`stack-register` の書き込みをする場合があること

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まる。次の URL のサーバを、insiders ではない通常のモードでつなぐよう、利用者に伝える。

```text
https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
```
