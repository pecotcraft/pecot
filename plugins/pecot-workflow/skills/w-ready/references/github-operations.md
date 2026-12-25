# GitHub の操作

Step 1・2 でボードのカードを読むとき、Step 4 の起票、既存の Issue に前提を付けるときに読む。

## ボードのカードを読む

1. ボードの owner と番号を、pecot-workflow の `project_list` で読む
2. `projects_list` で、ボードの欄（`list_project_fields`）を読む
3. `projects_list` で、カード（`list_project_items`）を全ページ読む。`fields` には、`pecot-status`・`Status`・`pecot-lane` の欄の ID を渡す

## Issue を作る

1. resource `pecot-template://issue/<名前>` を `.pecot/tmp/output/` に写し、frontmatter と本文を埋める
2. 書き込む値に関わるものだけを読む

   | 取得する情報 | 公式のツール |
   |---|---|
   | ボードの owner と番号 | pecot-workflow の `project_list` |
   | 親 Epic と sub-issue の題 | `issue_read`（`get`・`get_sub_issues`） |
   | 前提の Issue と、閉じる PR | `issue_read`（`get`） |
   | 前提の前提 | `issue_dependency_read`（`get_blocked_by`） |
   | 親と前提のカード | `projects_list`（`list_project_items`。query は `repo:<owner/repo> is:issue <番号>`） |
   | ボードのフィールドと Issue type | `projects_list`（`list_project_fields`）・`list_issue_fields`・`list_issue_types` |
   | 担当者に指定できるユーザー | `list_repository_collaborators` |

3. `issue_check` に、`method: create`、frontmatter の値と本文、読んだ結果（`reads`）を渡す。外れた項目は、直して通し直す
4. 通した値を、次の順に書き込む
   1. `issue_write`（`create`）。親の `parent_*` も渡す。結果に `issue` が無ければ止まる
   2. `issue_fields` を渡すときは `parent_*` を渡せないので、作った後に `sub_issue_write`（`add`）で親に付ける。`sub_issue_id` は結果の `issue.id`
   3. 前提ごとに `issue_dependency_write`（`add`・`type: blocked_by`）
   4. `projects_write` の `add_project_item` でボードに足し、`project_fields` を 1 つずつ `update_project_item` で書く
5. 担当を設定したときは `issue_read`（`get`）で読み直し、残らなかった人を利用者に伝える

## 前提を付け外しする

1. `issue_dependency_check` に、`issue_dependency_write` に渡すのと同じ値と、前提の種類（`wait`）を渡す
2. `issue_dependency_write` で追加・削除する
3. 結果に `body` があれば、`issue_check`（`update`）に通して `issue_write`（`update`）で書く
4. 結果に `expected_status` があれば、`projects_write` でカードの列に書く

## 公式の MCP をつなぐ

公式のツールが無い、または読み取りだけのときは、書かずに止まる。次の URL のサーバを、insiders ではない通常のモードでつなぐよう、利用者に伝える。

```text
https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral
```
