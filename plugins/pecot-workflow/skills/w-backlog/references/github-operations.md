# GitHub の操作

Step 1 でボードのカードを読むときと、ボードに無い列を足すとき、Step 7 で Epic を起票するときに読む。

## 使用するボードを決める

Issue の進行の状態を、利用者が確認するボードに反映できるよう、カードを読み書きする前に、pecot-workflow の `project_list` でボードを決める。

1. `project_list` の `repo` を、次の表のとおりに指定する

   | 作業 | `repo` |
   |---|---|
   | ボードのカードを読む | 省略する |
   | Issue を作る | Issue の作成先のリポジトリ |

2. 結果の `board` にある `owner` と `project_number` を、ボードの owner と番号にする
3. `board` が無ければ、カードの変更と Issue の作成をせずに、`warnings` の理由と対処方法を利用者に示して止まる

## ボードのカードを読む

1. [使用するボードを決める](#使用するボードを決める) の手順で、ボードを決める
2. `projects_list` で、ボードの欄（`list_project_fields`）を読む
3. `projects_list` で、カード（`list_project_items`）を全ページ読む。`fields` には、`pecot-status` の欄の ID を渡す

## Issue を作る

1. resource `pecot-template://issue/<名前>` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める
2. 書き込む値に関わるものだけを読む

   | 取得する情報 | 公式のツール |
   |---|---|
   | ボードの owner と番号 | pecot-workflow の `project_list`（[使用するボードを決める](#使用するボードを決める)） |
   | ボードのフィールド | `projects_list`（`list_project_fields`） |

3. `issue_check` に、`method: create`、frontmatter の値と本文、読んだ結果（`reads`）を渡す。外れた項目は、直して通し直す
4. 通した値を、次の順に書き込む
   1. `issue_write`（`create`）。エラーでないのに結果に `issue` が無ければ止まる
   2. `projects_write` の `add_project_item` でボードに足し、`project_fields` を 1 つずつ `update_project_item` で書く
5. 書き込みで値の誤りのエラーが返ったら、値を直して、その書き込みからやり直す。正しい値を決められなければ、エラーを利用者に示して止まる
6. 担当を設定したときは `issue_read`（`get`）で読み直し、残らなかった人を利用者に伝える

## ボードのフィールドを追加・修正する

1. `projects_list`（`list_project_fields`）で、ボードの欄を読む
2. pecot-workflow の `project_check` に、`owner`・`project`（ボードの番号）・`reads.fields` を渡す。`pecot-lane` を使うボードでは `lanes` も渡す
3. `problems` の欄と選択肢を `project-fields` の `changes` の形にして、`project_check` に通し直す。`problems` が空になるか、カードの値が失われる変更（`code` が `option-removed`・`field-removed`）だけになるまで繰り返す
   - 既存の選択肢の書き漏れで `option-removed` が返ったら、書き漏れた選択肢を `changes` に加える
4. カードの値を失う変更が残ったら、ボードを変更してよいかを決定のカードで聞く。承認を得られなければ、ボードを変更せずに止まる
   - カードを出す前に、`projects_list`（`list_project_items`、`field_names` に変更する欄の名前）で、全ページのカードを読む。返信には、失われる値を Issue ごとに示す
   - 例: `pecot-status` の欄を作成し直すと、すべてのカードから `pecot-status` の値が失われ、元に戻せない
5. [Actions でボードの欄を変更する](#actions-でボードの欄を変更する) の手順で、`params` に `project` と `changes` を指定して起動する
6. 欄を読み直して `project_activate` に渡す

## Actions でボードの欄を変更する

公式の MCP にこの操作のツールが無いので、リポにある GitHub Actions のワークフロー `pecot-github-ops.yml` を起動して行う。
`operation` は `project-fields` にする。`params` と結果の形は https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

1. `actions_run_trigger`（`run_workflow`）で、`workflow_id` に `pecot-github-ops.yml`、`ref` に既定のブランチを指定して起動する。`inputs` は `operation`・`request_id`（起動ごとに一意の短い値）・`params`（JSON の文字列）
2. `actions_list`（`list_workflow_runs`、`resource_id` は `pecot-github-ops.yml`）で、実行の一覧を読む。名前が `pecot github-ops project-fields <request_id>` の実行を探す。`actions_get`（`get_workflow_run`）で、完了まで 30 秒以上の間隔で読み直す
   - 実行が見つからなければ、[GitHub が開始しない実行](#github-が開始しない実行) の手順に進む
3. `get_job_logs` で、`PECOT_RESULT` で始まる行の JSON を読む。`"ok": true` なら `result` を次の手順に渡す

次のときは、実行の URL と `error` を利用者に示して止まる。

- 開始された実行が、すべて `"ok": false` で完了した。`invalid-input` は params を直して `project_check` に通し、起動し直す。`github-auth` は、`pecot-github-ops.yml` の先頭のコメントにある App の鍵と権限を確かめるよう伝える
- `error` の `kind` が `github-rate-limit` になった。GitHub のレート制限が解除されるまで、起動し直しても同じ結果になる。`message` の `after` の後の時刻を、失敗した job を再実行できる時刻として利用者に伝える
- 最初の起動から 10 分が経過しても、開始された実行が完了しない
- 起動の要求が 404 か 422 で拒否された。`workflow_install` で `pecot-github-ops.yml` を配置し直すよう伝える

`github-api` の 5xx では、書き込みが済んでいることがある。`projects_list`（`list_project_fields`）で確かめ、書けていなければ同じ params で起動し直す。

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
- 後から開始された実行が、`project-fields` の書き込みをする場合があること

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まる。次の URL のサーバを、insiders ではない通常のモードでつなぐよう、利用者に伝える。

```text
https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
```
