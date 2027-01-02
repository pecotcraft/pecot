# GitHub の操作

Step 1 で着手できる Issue を調べるとき、Step 2 のブランチ作成、Step 6・7 のカードの移動で読む。

## 使用するボードを決める

Issue の進行の状態を、利用者が確認するボードに反映できるよう、カードを読み書きする前に、pecot-workflow の `project_list` でボードを決める。

1. `project_list` の `repo` を、次の表のとおりに指定する

   | 作業 | `repo` |
   |---|---|
   | 着手できる Issue を調べる | 省略する |
   | Issue のカードを変更する | その Issue のリポジトリ |
   | 前提の Issue のカードを読む | 作業の Issue のリポジトリ |

2. 結果の `board` にある `owner` と `project_number` を、ボードの owner と番号にする
3. `board` が無ければ、カードを変更せずに、`warnings` の理由と対処方法を利用者に示して止まる
   - リポジトリがどの設定ファイルにも登録されていないとき（`is not in any project config`）は、[設定ファイルへの設定の追加](config-edit.md) に従って利用者に聞く
     - 手順 2 から始め、表の `not-in-project` の行を使う
     - 追加先は、手順 1 で決めずに、`warnings` に示された設定ファイルとする。2 つ以上あれば、登録先のボードも聞く
     - 登録したら、`project_list` を呼び直す

## 着手できる Issue を調べる

pecot-workflow の MCP ツール `issue_judge` に、公式の MCP で読んだものを `reads` で渡す。

1. [使用するボードを決める](#使用するボードを決める) の手順で、ボードを決める
2. `projects_list` で、ボードの欄（`list_project_fields`）を読む
3. `projects_list` で、カード（`list_project_items`）を全ページ読む。`fields` には、`pecot-status` の欄の ID を渡す
4. `Ready`・`Blocked` の Issue の前提を `issue_dependency_read`（`get_blocked_by`）で読む
5. `Ready`・`Blocked` の Issue とその前提を `issue_read`（`get`）で読む
6. 前提の Issue の `closed_by_pull_requests` にある `OPEN` の PR を、`pull_request_read`（`get`）で読む。PR の base が開発ブランチでなければ、base のブランチの PR も `list_pull_requests` で探して読む
   - 閉じた前提の Issue は、`MERGED` の PR を読む。PR の base が開発ブランチでなければ、base のブランチから作成された PR も読む
     - PR の一覧は、`list_pull_requests`（`head: <owner>:<base のブランチ>`、`state: all`、`perPage: 100`）で読む
7. 読んだ結果を `issue_judge` に渡す
8. `readiness.kind` が `unknown` の Issue があれば、`readiness.text` が案内する情報を読み、前に読んだ結果と一緒に、もう一度 `issue_judge` に渡す。新しく読める情報が無くなるまで繰り返す
   - 開発ブランチの未設定か、リポジトリの未登録を案内されたら、[設定ファイルへの設定の追加](config-edit.md) に従って設定する
9. 最後の判定でも `unknown` の Issue は、候補から外れたことに利用者が気づけるよう、着手できるかを判定できない理由と一緒に、着手の候補とは別に表示する

## ステータスを変更する

計画の Implementation に `同じ PR で閉じる Issue:` の行があれば、行にある Issue のカードも、作業中の Issue のカードと同じ値に変更する。

1. [使用するボードを決める](#使用するボードを決める) の手順で、ボードを決める
2. `projects_write` の `update_project_item` で書き込む。Issue は `item_owner`・`item_repo`・`issue_number` で指定する。`updated_field` は `{"name": "pecot-status", "value": "Active"}` のように、欄と選択肢の名前で指定する
3. エラーが返ったら、次の表のとおりに進む

   | エラー | 進め方 |
   |---|---|
   | Issue のカードがボードに無い（`item_not_in_project`） | 1 で選んだボードに `add_project_item` で追加し、2 と同じ値でもう一度書き込む |
   | `Status` の選択肢がボードに無い（`option_not_found`） | 変更せずに、次の作業へ進む |
   | ほかのエラー | エラーの内容を利用者に示して止まる |

## 作業を始める

1. `issue_read`（`get`）で作業の Issue と前提の Issue を、`issue_dependency_read`（`get_blocked_by`）で作業の Issue の前提を読む
   - 開いた PR のある前提の Issue ごとに、カードも読む
     - ボードは、[使用するボードを決める](#使用するボードを決める) の手順で決める
     - カードは、`projects_list`（`list_project_items`）で読む
     - `query` に `repo:<owner/repo> is:issue <番号>`、`field_names` に `["pecot-status"]` を渡す
     - 結果に続きのページがあれば、最後のページまで読む
   - 閉じた前提の Issue ごとに、`closed_by_pull_requests` にある `MERGED` の PR を `pull_request_read`（`get`）で読む。PR の base が開発ブランチでなければ、変更が開発ブランチに含まれるかを判定できるよう、base のブランチから作成された PR も読む
     - PR の一覧は、`list_pull_requests`（`head: <owner>:<base のブランチ>`、`state: all`、`perPage: 100`）で読む
2. `branch_check` に、`owner`・`repo`・`issue`・`branch` と、読んだ結果を渡す
   - `branch` は、SKILL.md の Step 2 で決める。前のセッションで作ったブランチがあれば、その名前にする
   - `base` は省いて通し、`problems` の `candidates` の値を `base` にして通し直す
   - `code` が `read-required` の `problems` が返ったら、`message` が案内する情報を読み、前に読んだ結果と一緒に渡して通し直す
   - ほかの `problems` が返ったら、利用者に示して止まる。`message` にある操作をするかは利用者が決める
3. セッションの git の決まりが push 先のブランチを決めているときは、push 先の名前のブランチを次の順に確かめる。確かめのコマンドが失敗したときも、利用者に示して止まる
   1. `git ls-remote --exit-code origin refs/heads/<push 先>`。終了コードが 2 なら remote に無い
   2. 手元にあれば、`git fetch origin <base>` を実行する。`git rev-list --count FETCH_HEAD..refs/heads/<push 先>` で commit を数える
   3. remote にあるか、commit が 1 つ以上あれば、利用者に示して止まる
   4. どちらも無ければ、手元のブランチを削除し（そのブランチにいれば、先に `git switch --detach`）、`git fetch --prune origin` を実行する
4. [Actions でブランチを作る](#actions-でブランチを作る) の手順で、ブランチを作る。`github-not-found` が返ったら、利用者に示して止まり、1 からやり直す
5. `session_start` に、`issue_ref` と Issue の題（`title`）を渡す。4 の結果の `base`・`sha` と、`branch_check` が返した `stacked_on` も渡す
6. [ステータスを変更する](#ステータスを変更する) の手順で、カードを `Active` へ動かす

commit と push は、Issue に紐づくブランチで行う。push は、Step 6 の承認のカードに push するブランチを書き、その承認を得てから行う。

## 計画の承認の後の Status

1. `issue_read`（`get`）で Issue を読み直す
2. `closed_by_pull_requests` に `OPEN` の PR があれば `In Progress`、無ければ `Todo` にする。`closed_by_pull_requests` が無いときと、`total_count` が `references` の件数より多いときは、`list_pull_requests` で確かめる
   - `head` は `<owner>:<Issue に紐づくブランチ>`、`state` は `open` にする
3. [ステータスを変更する](#ステータスを変更する) の手順で書き込む

## Actions でブランチを作る

公式の MCP にこの操作のツールが無いので、リポにある GitHub Actions のワークフロー `pecot-github-ops.yml` を起動して行う。
`operation` は `link-branch` にする。`params` と結果の形は https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

1. `actions_run_trigger`（`run_workflow`）で、`workflow_id` に `pecot-github-ops.yml`、`ref` に既定のブランチを指定して起動する。`inputs` は `operation`・`request_id`（起動ごとに一意の短い値）・`params`（JSON の文字列）
2. `actions_list`（`list_workflow_runs`、`resource_id` は `pecot-github-ops.yml`）で、実行の一覧を読む。名前が `pecot github-ops link-branch <request_id>` の実行を探す。`actions_get`（`get_workflow_run`）で、完了まで 30 秒以上の間隔で読み直す
   - 実行が見つからなければ、[GitHub が開始しない実行](#github-が開始しない実行) の手順に進む
3. `get_job_logs` で、`PECOT_RESULT` で始まる行の JSON を読む。`"ok": true` なら `result` を次の手順に渡す

次のときは、実行の URL と `error` を利用者に示して止まる。

- 開始された実行が、すべて `"ok": false` で完了した。`invalid-input` は params を直して `branch_check` に通し、起動し直す。`github-auth` は、`pecot-github-ops.yml` の先頭のコメントにある App の鍵と権限を確かめるよう伝える
- `error` の `kind` が `github-rate-limit` になった。GitHub のレート制限が解除されるまで、起動し直しても同じ結果になる。`message` の `after` の後の時刻を、失敗した job を再実行できる時刻として利用者に伝える
- 最初の起動から 10 分が経過しても、開始された実行が完了しない
- 起動の要求が 404 か 422 で拒否された。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`github-api` の 5xx では、書き込みが済んでいることがある。`list_branches` で確かめ、書けていなければ同じ params で起動し直す。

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
- 後から開始された実行が、`link-branch` の書き込みをする場合があること

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まる。次の URL のサーバを、insiders ではない通常のモードでつなぐよう、利用者に伝える。

```text
https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
```
