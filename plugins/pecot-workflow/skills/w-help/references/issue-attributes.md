# Issue の機能を名前で指定する

Issue の機能（フィールド・担当者・マイルストーンなど）の値を、名前で設定する・変える・外すときに読む。w-ready・w-issueize・w-quick の Issue の作成でも使う。

Issue には、ボードのフィールド・Issue fields・担当者・マイルストーン・Issue type・ラベルなどの機能が付く。
どの機能も、GitHub の公式の MCP のツールで、名前で値を入れる。書く前に pecot-workflow の `issue_check` に通すと、名前と値が定義に合うかを確かめ、外れたら候補を返す。

| 目的 | 使うツール |
|---|---|
| Issue の機能と指定できる値を確認する | `projects_list`（`list_project_fields`）・`list_issue_fields`・`list_issue_types` |
| Issue の作成時に値を設定する | テンプレートの `issue_fields`・`project_fields`・`labels`・`assignees`・`milestone`・`type` に書き、`issue_check` に通す |
| 起票済みの Issue の値を変更・削除する | `issue_check`（`update`）に通してから、`issue_write`（`update`）・`projects_write`（`update_project_item`） |
| 入っている値を見る | `issue_read`（`get`）・`projects_list`（`list_project_items`） |

- 名前はボードや Issue fields の表示のとおりに書く。値を外すときは、`issue_fields` は `delete: true`、ボードの欄は `value` に null を書く
- どの機能を使うかは、プロジェクトが決める。指定しなかった機能は空のままにする
- 進行の欄と組み込みの Status は、[GitHub に公式の MCP と github-ops で書く](github-write.md) の「列を動かす」で動かす。親 Epic と前提は、起票のときのテンプレートか、[GitHub に公式の MCP と github-ops で書く](github-write.md) の「前提を付け外しする」で付ける
