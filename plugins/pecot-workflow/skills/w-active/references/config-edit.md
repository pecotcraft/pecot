# 設定ファイルへの設定の追加

Step 2 で `branch_check` が、開発ブランチの未設定か、リポジトリの未登録を返したときに読む。

1. `message` にある設定ファイルを開く。パスが無ければ、pecot-workflow の MCP ツール `project_get` を `key` なしで呼び、結果の `configPath` のファイルにする
2. 次の表の内容を、決定のカードで聞く

   | `branch_check` の結果 | 聞くこと | 追加するもの |
   |---|---|---|
   | `develop_branch is not set for <owner/repo>` | 開発ブランチの名前。推奨は既定のブランチ | `repositories` の、そのリポジトリの項目の `develop_branch` |
   | `not-in-project` | 「設定ファイルに追加する」か「追加せずに着手をやめる」か。説明に `develop_branch` の値を書く | `repositories` の新しい項目 |

   項目の形は `{"owner": "example-org", "name": "example-app", "develop_branch": "main"}`。両方の結果があるときは、リポジトリを追加する行に従う
3. 答えを追加し、`branch_check` に同じ入力で通し直す
4. 変更した設定ファイルのパスと、変更を commit していないことを伝えて、着手を続ける。commit するかは利用者が決める

設定ファイルの `owner` と Issue のリポジトリの owner が異なるときは、ボードに登録できない。両方の owner の名前を挙げてその旨を伝え、着手をやめる。
