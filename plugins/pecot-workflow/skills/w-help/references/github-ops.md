# github-ops で書く

w-pr の Step 3 や w-onboarding の Step 2・4 などで、公式の MCP に書く手が無い操作を github-ops で書くときに読む。

公式の MCP に書く手が無い操作は、導入先のリポの `pecot-github-ops.yml` が 1 つずつ行う。スキルは公式の MCP の Actions のツールで起動し、job のログから結果を読んで先へ進む。

| operation | 使う場面 | 事前のチェック |
|---|---|---|
| `link-branch` | Issue につないだブランチを作る | `branch_check` |
| `stack-register` | 子 PR を親 PR のスタックに登録する | — |
| `project-fields` | ボードの欄を作る・修正する | `project_check`（`fields`） |
| `project-view` | ボードのビューを作る | — |
| `project-link` | リポをボードにつなぐ | — |
| `repo-settings` | 既定のブランチと「head ブランチを自動で消す」の設定を読む | — |
| `workflow-doctor` | secret と variable の名前と、リポに配置したテンプレートを読む。`params.project` を渡すと、ボードの既定の自動化も読む | — |
| `pr-attach` | gh が動かないクラウドのスレッドで、PR の本文に画像を載せる（w-pr） | — |
| `markdown-render` | スクリーンショット用の Markdown を、GitHub と同じ HTML にする（w-pr） | — |

operation ごとの params と返すものは、https://pecotcraft.github.io/pecot/reference/tools/pecot-actions-tools.html の github-ops にある。

## 起動して結果を読む

1. `request_id` を決める。同じ operation を何度起動しても見分けられる、短い一意の値にする
2. `actions_run_trigger`（`run_workflow`）で起動する
   - `workflow_id` は `pecot-github-ops.yml`、`ref` はリポの既定のブランチにする
   - `inputs` に `operation`・`request_id`・`params`（JSON の文字列）を渡す
3. `actions_list`（`list_workflow_runs`）で、実行の名前が `pecot github-ops <operation> <request_id>` のものを探す
4. `actions_get`（`get_workflow_run`）で、終わるまで読み直す
5. `get_job_logs` で job のログを読み、`PECOT_RESULT` で始まる行の JSON を抽出する。行の先頭に時刻が付いていれば、外して読む
6. JSON が `"ok": true` なら、`result` を次の手順に渡す

## 停止するとき

次のときは先へ進まず、実行の URL を利用者に示して止まる。

- JSON が `"ok": false`。`error.kind` と `error.message` も示す
- 起動から 10 分たっても終わらない
- 実行が見つからない。リポに `pecot-github-ops.yml` が無ければ、`workflow_install` で `pecot-github-ops.yml` を配置するよう伝える
- 起動を 422 で断られた。リポに配置したテンプレートが古く、`operation` の選択肢にその操作が無い。`workflow_install` でテンプレートを配置し直すよう伝える

`error.kind` ごとの直し方は次のとおり。

| `error.kind` | 修正方法 |
|---|---|
| `invalid-input` | params の形を修正する。先に通すチェックがある operation は、チェックに通し直す |
| `order-conflict` | スタックの順が合わない。`message` の PR の並びを利用者に示し、どう解消するかを決めてもらう |
| `github-auth` | App の variable と secret、App の権限を確かめるよう伝える。`pr-attach` では secret `PECOT_ATTACH_TOKEN` の PAT を確かめる。要るものはテンプレートの先頭のコメントにある |
| `github-api` | GitHub が断った。`message` を示す。5xx のときは、次の節に従ってやり直す |

## 再実行前の確認

GitHub が 5xx を返しても、書き込みが済んでいることがある。書き込みをやり直す前に、書いたものを読んで確かめる。

| operation | 取得する情報 |
|---|---|
| `link-branch` | `list_branches` でブランチがあるか |
| `stack-register` | 子 PR の base（`pull_request_read`） |
| `project-fields`・`project-view` | `projects_list`（`list_project_fields`）・`projects_get` |
| `pr-attach` | `pull_request_read` で、本文の画像の参照が user-attachments の URL に変わったか。一時ブランチは消えているので、操作をやり直すときは `push-ops-files.cjs` から打ち直す |
| `markdown-render` | `list_commits`（`sha` に一時ブランチ）で、先頭の commit が `.html` を足したものか。足していれば、その commit の SHA を `fetch-render.cjs` に渡す。一時ブランチは残るので、書けていなければ同じ params で起動し直す |

書けていれば、やり直さずに先へ進む。書けていなければ、同じ params で起動し直す。
