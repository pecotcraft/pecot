# GitHub の操作

Step 3 で、Issue を一括で投稿するときに読む。

## 使用するボードを決める

Issue の進行の状態を、利用者が確認するボードに反映できるよう、カードを読み書きする前に、pecot-workflow の `project_list` でボードを決める。

1. `project_list` の `repo` を、次の表のとおりに指定する

   | 作業 | `repo` |
   |---|---|
   | Issue を作る | Issue の作成先のリポジトリ |
   | 前提の Issue のカードを読む | Issue の作成先のリポジトリ |

2. 結果の `board` にある `owner` と `project_number` を、ボードの owner と番号にする
3. `board` が無ければ、カードの変更と Issue の作成をせずに、`warnings` の理由と対処方法を利用者に示して止まる

## Issue を作る

1. resource `pecot-template://issue/<名前>` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める
2. 書き込む値に関わるものだけを読む

   | 取得する情報 | 公式のツール |
   |---|---|
   | ボードの owner と番号 | pecot-workflow の `project_list`（[使用するボードを決める](#使用するボードを決める)） |
   | 親 Epic と sub-issue の題 | `issue_read`（`get`・`get_sub_issues`） |
   | 前提の Issue と、閉じる PR | `issue_read`（`get`） |
   | 前提の前提 | `issue_dependency_read`（`get_blocked_by`） |
   | 前提のカード | `projects_list`（`list_project_items`。query は `repo:<owner/repo> is:issue <番号>`） |
   | ボードのフィールド | `projects_list`（`list_project_fields`） |

3. `issue_check` に、`method: create`、frontmatter の値と本文、読んだ結果（`reads`）を渡す。外れた項目は、直して通し直す。全部の Issue を 1 回で通す
4. 通した値を、次の順に書き込む。1 件ずつ、本文の `{{issue:<key>}}` と `blocked_by` の key を、作成した Issue の番号に置き換えてから書く
   1. `issue_write`（`create`）。親の `parent_*` も渡す。エラーでないのに結果に `issue` が無ければ止まる
   2. `issue_fields` を渡すときは `parent_*` を渡せないので、作った後に `sub_issue_write`（`add`）で親に付ける。`sub_issue_id` は結果の `issue.id`
   3. 前提ごとに `issue_dependency_write`（`add`・`type: blocked_by`）
   4. `projects_write` の `add_project_item` でボードに足し、`project_fields` を 1 つずつ `update_project_item` で書く
5. 書き込みで値の誤りのエラーが返ったら、値を直して、その書き込みからやり直す。正しい値を決められなければ、エラーを利用者に示して止まる
6. 担当を設定したときは `issue_read`（`get`）で読み直し、残らなかった人を利用者に伝える

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まる。次の URL のサーバを、insiders ではない通常のモードでつなぐよう、利用者に伝える。

```text
https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
```
