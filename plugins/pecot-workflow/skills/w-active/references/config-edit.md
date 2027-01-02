# 設定ファイルへの設定の追加

次のどれかに当てはまるときに読む。

- Step 1 で、`issue_judge` が開発ブランチの未設定か、リポジトリの未登録を案内した
- Step 2 で、`branch_check` が開発ブランチの未設定か、リポジトリの未登録を返した
- `project_list` が、リポジトリの未登録を返した

1. 設定を追加するファイルを、次の順に決める
   1. `issue_judge` の `readiness.text`、`branch_check` の `message`、`project_list` の `warnings` のどれかにある設定ファイル
   2. パスが無ければ、pecot-workflow の MCP ツール `project_get` の結果の `configPath` のファイル
   3. `project_get` もリポジトリの未登録を返したら、結果の `detail` にある設定ファイル。2 つ以上あれば、登録先のボードを決定のカードで聞く
2. 次の表の内容を、決定のカードで聞く

   | ツールの結果 | 聞くこと | 追加するもの |
   |---|---|---|
   | `develop_branch is not set for <owner/repo>` | 開発ブランチの名前。推奨は既定のブランチ | `repositories` の、そのリポジトリの項目の `develop_branch`。項目が無ければ、項目も追加する |
   | `not-in-project` か `is not in any project config` | 「設定ファイルに追加する」か「追加せずに着手をやめる」か。説明に `develop_branch` の値を書く | `repositories` の新しい項目 |

   項目の形は `{"owner": "example-org", "name": "example-app", "develop_branch": "main"}`。両方の結果があるときは、リポジトリを追加する行に従う
3. 答えを追加し、結果を返したツールに同じ入力で通し直す
4. 変更した設定ファイルのパスと、変更を commit していないことを伝えて、着手を続ける。commit するかは利用者が決める

設定ファイルの `owner` と Issue のリポジトリの owner が異なるときは、ボードに登録できない。両方の owner の名前を挙げてその旨を伝え、着手をやめる。
