# GitHub に公式の MCP と github-ops で書く

Step 1 の Issue の作成、Step 2 のブランチ作成、Step 6・7 のカードの移動で読む。

- [Issue を作る](#issue-を作る)
- [ステータスを変更する](#ステータスを変更する)
- [作業を始める](#作業を始める)
- [計画の承認の後の Status](#計画の承認の後の-status)
- [github-ops で書く](#github-ops-で書く)
- [公式の MCP をつなぐ](#公式の-mcp-をつなぐ)

スキルは GitHub の公式の MCP のツールで読み書きする。次の表の「事前のチェック」にツールがある値は、書き込む前に、そのツールに通す。
チェックのツールは書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を受け取り、pecot の決まりに合うかを返す。`problems` が空なら、同じ値をそのまま書き込みのツールに渡す。
公式の MCP に書き込みのツールが無い操作は、`pecot-github-ops.yml` の operation で書き込む。起動と結果の読み方は [github-ops で書く](#github-ops-で書く) にある。

| 書くもの | 事前のチェック | 書き込み手段 |
|---|---|---|
| Issue の作成・書き換え | `issue_check` | `issue_write` |
| 親 Epic | `issue_check`（作成と一緒に） | `issue_write` の `parent_*`、または `sub_issue_write` |
| 前提条件の設定（blocked by） | `issue_check`（作成と一緒に）、`issue_dependency_check`（作成の後） | `issue_dependency_write` |
| ボードのフィールド（作成時のフィールド・`pecot-lane` など） | `issue_check` | `projects_write` |
| 着手・PR の作成など、その他の列と `Status` の変更 | — | `projects_write`（`update_project_item`） |
| Issue にリンクしたブランチ（作業を開始する） | `branch_check` | github-ops の `link-branch` |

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

Issue につないだブランチを作り、手元に作業を記録し、カードを `Active` へ動かす。

1. 作業の Issue と前提を読む
   - `issue_read`（`get`）で、作業の Issue と、前提の Issue を 1 つずつ読む
   - `issue_dependency_read`（`get_blocked_by`）で、作業の Issue の前提を読む
   - 前提が `Pending` の列にあるかも確認するときは、`projects_list` で前提のカード（`list_project_items`）と欄（`list_project_fields`）も読む
   - 前のセッションで作業の Issue に紐づくブランチを作っていれば、2・4 の `branch` にその名前を渡す
     - `link-branch` は、新しく作らずにそのブランチと、`base` との分かれ目の `sha` を返す
2. `branch_check` に、github-ops の `link-branch` に渡す `issue`・`branch`・`base` と、リポの `owner`・`repo`、読んだ結果（`reads`）を渡す
   - `branch` は、`feat/` などの接頭辞と短い英語のケバブケースの説明に、`/<Issue番号>` を続けた名前にする
   - セッションの git の決まりが push 先のブランチを決めているときは、接頭辞と説明の代わりに、push 先の名前に `/<Issue番号>` を続けて `branch` にする
     - 例: プロジェクトのスレッドの push 先が `claude/project-thread-xnr2k9` なら、`claude/project-thread-xnr2k9/928`
     - push 先の名前そのもののブランチは作る・push する対象にしない
   - `base` は、まず省いて通す。`problems` の `base` の項目の `candidates` を `base` にして通し直す。前提の上にスタックするときは前提のブランチ、ほかは開発ブランチになる
   - 前提が残っているなど、`problems` が返ったら、利用者に示して止まる。前提はそのまま残す
3. セッションの git の決まりが push 先のブランチを決めているときは、push 先の名前のブランチを確認する。そのブランチの作業を利用者が扱えるよう、Issue のブランチを作る前に確認する
   1. `git ls-remote --exit-code origin refs/heads/<push 先>` で、remote にあるかを確認する。終了コードが 0 ならあり、2 なら無い。ほかの終了コードは確認の失敗として、利用者に示して止まる
   2. 手元に push 先の名前のブランチがあれば、`git fetch origin <base>` を実行する。続けて `git rev-list --count FETCH_HEAD..refs/heads/<push 先>` で、base からの commit を数える。`git fetch` か `git rev-list` が失敗したら、確認の失敗として利用者に示して止まる
   3. remote にあるか、base からの commit が 1 つ以上あれば、そのことを利用者に示して止まる
   4. どちらも無ければ、手元の push 先の名前のブランチを削除する。作業ツリーがそのブランチにあれば、`git switch --detach` で出てから削除する。続けて `git fetch --prune origin` で、手元に残った `refs/remotes/origin/<push 先>` を削除してから 4 へ進む
4. github-ops の `link-branch` で作る。手順は [github-ops で書く](#github-ops-で書く)
5. `session_start` に、`issue_ref`・Issue の題（`title`）と、`link-branch` の結果の `base`・`sha` を渡す。`branch_check` が `stacked_on` を返したときは、それも渡す
   - `reads.pull_requests` に、今のブランチの PR を `list_pull_requests`（`head` に `<owner>:<今のブランチ>`、`state: all`）で読んで渡す。前にマージされた PR の片付けが残っていれば、結果の `leftovers` に出る
6. [ステータスを変更する](#ステータスを変更する) の手順で、カードを `Active` へ動かす

commit と push は Issue に紐づくブランチで行う。
セッションの git の決まりが明示の許可なしにほかのブランチへ push しないよう求めるときは、利用者の承認をその許可にする。
push は承認を取ってから行う。Step 6 の計画の承認の決定のカードに push するブランチを書き、計画の承認を許可にする。

## 計画の承認の後の Status

計画の承認を受けたら、Issue に開いた PR がリンクされているかで `Status` を決める。

1. `issue_read`（`get`）で Issue を読み直す
2. `closed_by_pull_requests` の `references` に、`state` が `OPEN` の PR があれば `In Progress`、無ければ `Todo` にする
   - `closed_by_pull_requests` が無いときは、`list_pull_requests` で、Issue に紐づくブランチの開いた PR を読んで決める
   - `references` に `OPEN` の PR が無く、`total_count` が `references` の件数より多いときも、`list_pull_requests` で読んで決める
   - `list_pull_requests` には、`head` に `<owner>:<Issue に紐づくブランチ>`、`state` に `open` を渡す
3. [ステータスを変更する](#ステータスを変更する) の手順で書き込む

## github-ops で書く

公式の MCP に書く手が無い操作は、導入先のリポの `pecot-github-ops.yml` が 1 つずつ行う。スキルは公式の MCP の Actions のツールで起動し、job のログから結果を読んで先へ進む。

| operation | 使う場面 | 事前のチェック |
|---|---|---|
| `link-branch` | Issue につないだブランチを作る | `branch_check` |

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
| `link-branch` | `list_branches` でブランチがあるか |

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
