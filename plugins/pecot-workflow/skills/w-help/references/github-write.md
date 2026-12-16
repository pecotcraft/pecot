# GitHub に公式の MCP と github-ops で書く

w-quick・w-active・w-pr・w-ready・w-issueize・w-backlog・w-breakdown・w-onboarding が、GitHub の書き込み Step で読む。

## 目次

- [Issue を作る](#issue-を作る)
- [Issue を書き換える](#issue-を書き換える)
- [前提を付け外しする](#前提を付け外しする)
- [コメントを書く](#コメントを書く)
- [ステータスを変更する](#ステータスを変更する)
- [作業を始める](#作業を始める)
- [PR の作成と更新](#pr-の作成と更新)
- [PR をマージする](#pr-をマージする)
- [ボードを作る](#ボードを作る)

スキルは GitHub の公式の MCP のツールで読み書きする。値を書き込む前に、pecot-workflow のチェックのツールに通す。
チェックのツールは書き込みのツールに渡すのと同じ値と、公式の MCP で読んだ結果（`reads`）を受け取り、pecot の決まりに合うかを返す。`problems` が空なら、同じ値をそのまま書き込みのツールに渡す。
公式の MCP に書き込みのツールが無い操作は、`pecot-github-ops.yml` の operation で書き込む。起動と結果の読み方は「github-ops で書く」にある。

| 書くもの | 事前のチェック | 書き込み手段 |
|---|---|---|
| Issue の作成・書き換え | `issue_check` | `issue_write` |
| 親 Epic | `issue_check`（作成と一緒に） | `issue_write` の `parent_*`、または `sub_issue_write` |
| 前提条件の設定（blocked by） | `issue_check`（作成と一緒に）、`issue_dependency_check`（作成の後） | `issue_dependency_write` |
| ボードのフィールド（作成時のフィールド・`pecot-lane` など） | `issue_check` | `projects_write` |
| 前提条件の追加・削除に伴う変更 | `issue_dependency_check` | `projects_write` |
| 着手・PR の作成など、その他の列の移動 | `board_check` | `projects_write`（`update_project_item`） |
| コメント | `issue_comment_check` | `add_issue_comment`・`update_issue_comment` |
| Issue にリンクしたブランチ（作業を開始する） | `branch_check` | github-ops の `link-branch` |
| PR の作成・書き換え・マージ | `pr_check`（`create`・`update`・`merge`） | `create_pull_request`・`update_pull_request`・`merge_pull_request` |
| スタック PR の登録 | — | github-ops の `stack-register` |
| クラウドのスレッドで PR の本文の画像 | — | github-ops の `pr-attach` |
| ボードの作成 | `project_check`（`create`） | `create_project` |
| ボードのフィールド | `project_check`（`fields`） | github-ops の `project-fields` |
| ボードのビューとリポジトリのリンク | — | github-ops の `project-view`・`project-link` |

公式のツールはつなぎ先（claude.ai のコネクタ・手元の MCP サーバ・Actions のテンプレートのサーバ）で接続の名前が違っても、ツール名で指す。
公式のツールが無い、または読み取りだけのときは、書き込まずに止める。利用者に、GitHub の公式の MCP サーバを書き込みのできる形でつなぐよう伝える。つなぎ方は「公式の MCP をつなぐ」にある。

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

## Issue を書き換える

`issue_check` に `method: update` で通してから、`issue_write`（`update`）で書き込む。ボードの欄は `projects_write` で書き込む。
カードが属する列（`pecot-status`）・組み込みの `Status`・親・前提は、書き換えでなく別の手順で変更する。列は下の「ステータスを変更する」、前提は下の「前提を付け外しする」で変更する。

## 前提を付け外しする

1. `issue_dependency_check` に、`issue_dependency_write` に渡すのと同じ値と、前提の種類（`wait`）を渡す
2. `issue_dependency_write` で追加する・削除する
3. 結果に `body` があれば、それが `## Waits for merge` の節を直した本文なので、`issue_check`（`update`）に通して `issue_write`（`update`）で書き込む
4. 結果の `expected_status` があれば、`projects_write` でカードの列をその値に書き込む

## コメントを書く

1. resource `pecot-template://comment/<名前>` を写して本文を書く
2. `issue_comment_check` に通す
3. コメントを初めて投稿するときは `add_issue_comment`、更新するときは `update_issue_comment` を使う。初めて投稿したら、結果の `id` を、ファイルの `comment_id` に書いておく

## ステータスを変更する

1. ボードの owner と番号を pecot-workflow の `project_list` で読む。`projects_list` で、ボードの欄（`list_project_fields`）と、動かす Issue のカード（`list_project_items`）を読む。`Ready`・`Blocked` へカードを動かすときは、Issue と前提も読む（`issue_read`・`issue_dependency_read`）
2. `board_check` に、`update_project_item` に渡すのと同じ値と、読んだ結果を渡す
3. `projects_write` の `update_project_item` で書き込む。カードがボードに無いときは、先に `add_project_item` で足す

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
4. github-ops の `link-branch` で作る。手順は「github-ops で書く」
5. `session_start` に、`issue_ref`・Issue の題（`title`）と、`link-branch` の結果の `base`・`sha` を渡す。`branch_check` が `stacked_on` を返したときは、それも渡す
   - `reads.pull_requests` に、今のブランチの PR を `list_pull_requests`（`head` に `<owner>:<今のブランチ>`、`state: all`）で読んで渡す。前にマージされた PR の片付けが残っていれば、結果の `leftovers` に出る
6. [ステータスを変更する](#ステータスを変更する) の手順で、カードを `Active` へ動かす

commit と push は Issue に紐づくブランチで行う。
セッションの git の決まりが明示の許可なしにほかのブランチへ push しないよう求めるときは、利用者の承認をその許可にする。
push は承認を取ってから行う。w-active・w-quick は計画の承認の決定のカードに push するブランチを書き、計画の承認を許可にする。

## PR の作成と更新

1. resource `pecot-template://pr/create` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める。frontmatter の鍵は `create_pull_request` の引数の名前になっている。
   差し替えたテンプレート（`.github/pull_request_template.md` など）を使うときは、`template` にそのパスを指定する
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
4. 通した値から `template` と `screenshot` を除いて、`create_pull_request` に渡す
5. スタックしたブランチでは github-ops の `stack-register` で、作った PR（`pr`）を親の PR（`parent_pr`）のスタックに登録する
6. [ステータスを変更する](#ステータスを変更する) の手順で、作業の Issue のカードを `In Review` へ動かす

書き換えは `pull_request_read`（`get`）で PR を読み、`pr_check` に `method: update` で通してから、`update_pull_request` で書き込む。

## PR をマージする

1. マージする PR と、その base を head とする開いた PR を読む
   - マージする PR は `pull_request_read`（`get`）で読む
   - base を head とする PR は `list_pull_requests`（`head` に `<owner>:<base>`、`state: open`）で読む
2. `pr_check` に `method: merge` で、`merge_pull_request` に渡す `pullNumber`・`merge_method`・`expectedHeadSha` と、読んだ結果を渡す
3. `merge_pull_request` でマージする。merge queue のリポで断られたら、利用者に GitHub の画面でマージを頼む

## ボードを作る

1. `projects_list`（`list_projects`）で、同じ owner のボードを読む
2. `project_check` に `method: create` で、`create_project` に渡す値と読んだ結果を渡してから、`create_project` で作る
3. `projects_list`（`list_project_fields`）で欄を読み、同梱の欄の定義から github-ops の `project-fields` の `changes` を組み立てる
4. `project_check` に `method: fields` で、`changes` と読んだ欄を渡す。`problems` に挙がった欄と選択肢を `changes` に足して通し直す。`deletable` の欄は、利用者が欄を削除すると決めたときだけ `changes` に追加する
5. github-ops の `project-fields`、続けて `project-view` を起動する
