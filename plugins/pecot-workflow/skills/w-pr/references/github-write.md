# GitHub に公式の MCP と github-ops で書く

Step 3 の PR の作成と、画像の添付・Markdown の描画で読む。

- [PR の作成と更新](#pr-の作成と更新)
- [ステータスを変更する](#ステータスを変更する)
- [github-ops で書く](#github-ops-で書く)
- [公式の MCP をつなぐ](#公式の-mcp-をつなぐ)

スキルは GitHub の公式の MCP のツールで読み書きする。次の表の「事前のチェック」にツールがある値は、書き込む前に、そのツールに通す。
チェックのツールは書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を受け取り、pecot の決まりに合うかを返す。`problems` が空なら、同じ値をそのまま書き込みのツールに渡す。
公式の MCP に書き込みのツールが無い操作は、`pecot-github-ops.yml` の operation で書き込む。起動と結果の読み方は [github-ops で書く](#github-ops-で書く) にある。

| 書くもの | 事前のチェック | 書き込み手段 |
|---|---|---|
| 着手・PR の作成など、その他の列と `Status` の変更 | — | `projects_write`（`update_project_item`） |
| PR の作成・書き換え・マージ | `pr_check`（`create`・`update`・`merge`） | `create_pull_request`・`update_pull_request`・`merge_pull_request` |
| スタック PR の登録 | — | github-ops の `stack-register` |
| クラウドのスレッドで PR の本文の画像 | — | pecot-workflow の `pr_attachment_create` |

公式のツールはつなぎ先（claude.ai のコネクタ・手元の MCP サーバ・pecot-actions のワークフローのサーバ）で接続の名前が違っても、ツール名で指す。
公式のツールが無い、または読み取りだけのときは、書き込まずに止める。利用者に、GitHub の公式の MCP サーバを書き込みのできる形でつなぐよう伝える。つなぎ方は [公式の MCP をつなぐ](#公式の-mcp-をつなぐ) にある。

## PR の作成と更新

1. resource `pecot-template://pr/create` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める。frontmatter の鍵は `create_pull_request` の引数の名前になっている
   - `base` は、`session_show` の `baseBranch` から、先頭の remote の名前と `/` を除いたブランチにする
   - 本文の末尾の `Closes #` に、作業中の Issue の番号を書く
2. 決まりに要るものを読む
   - head のブランチ名の末尾の番号の Issue を `issue_read`（`get`）で読む
   - スタックしたブランチでは親のブランチの PR を `list_pull_requests`（`head` に `<owner>:<base>`、`state: all`）で読む
3. `pr_check` に `method: create` で、frontmatter の値・本文（`body`）・読んだ結果（`reads`）を渡す。外れた項目が返ったら、直して通し直す
   - `base-mismatch` には `candidates` のブランチに直す
   - 親の PR が開いていないと返ったら、利用者に示して止まる
   - `head-issue` が返ったら、利用者に示して止まる
     - 作業の記録（`session_start` が作成し、`session_finish` が削除する）がある作業ツリーでは、`/<Issue番号>` で終わらない head から PR を作れない
4. 通した値を、`create_pull_request` に渡す
5. スタックしたブランチでは github-ops の `stack-register` で、作った PR（`pr`）を親の PR（`parent_pr`）のスタックに登録する
6. [ステータスを変更する](#ステータスを変更する) の手順で、作業の Issue のカードを `In Review` へ動かす

書き換えは `pull_request_read`（`get`）で PR を読み、`pr_check` に `method: update` で通してから、`update_pull_request` で書き込む。

## ステータスを変更する

1. ボードの owner と番号を pecot-workflow の `project_list` で読む。結果が 2 件以上なら、`.pecot/config/projects/<name>.json` の `repositories` に Issue のリポジトリがあるボードを使う。1 つに決まらなければ、書き込まずに、候補を利用者に示して止まる
2. `projects_write` の `update_project_item` で書き込む。Issue は `item_owner`・`item_repo`・`issue_number` で指定する。`updated_field` は `{"name": "pecot-status", "value": "Active"}` のように、欄と選択肢の名前で指定する
3. エラーが返ったら、次の表のとおりに進む

   | エラー | 進め方 |
   |---|---|
   | Issue のカードがボードに無い（`item_not_in_project`） | 1 で選んだボードに `add_project_item` で追加し、2 と同じ値でもう一度書き込む |
   | `Status` の選択肢がボードに無い（`option_not_found`） | 変更せずに、次の作業へ進む |
   | ほかのエラー | エラーの内容を利用者に示して止まる |

## github-ops で書く

公式の MCP に書く手が無い操作は、導入先のリポの `pecot-github-ops.yml` が 1 つずつ行う。スキルは公式の MCP の Actions のツールで起動し、job のログから結果を読んで先へ進む。

| operation | 使う場面 | 事前のチェック |
|---|---|---|
| `stack-register` | 子 PR を親 PR のスタックに登録する | — |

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
| `stack-register` | 子 PR の base（`pull_request_read`） |
| `pr-attach` | `pull_request_read` で、本文の画像の参照が user-attachments の URL に変わったか。変わっていなければ、`pr_attachment_create` を呼び出し直す |

書けていれば、やり直さずに先へ進む。書けていなければ、`stack-register` は同じ params で起動し直す。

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
