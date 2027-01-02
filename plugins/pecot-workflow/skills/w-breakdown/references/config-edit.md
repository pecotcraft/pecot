# 設定ファイルへの設定の追加

次のどちらかに当てはまるときに読む。

- Step 1 で、`project_get` がリポジトリの未登録を返した
- Step 2 で、`project_get` の結果に作成先のリポの `develop_branch` が無いか、null だった

1. 設定を追加するファイルを、次の順に決める
   1. `project_get` の結果の `configPath` のファイル
   2. `project_get` がリポジトリの未登録を返したら、結果の `detail` にある設定ファイル。2 つ以上あれば、登録先のボードを決定のカードで聞く
2. 次の表の内容を、決定のカードで聞く

   | `project_get` の結果 | 質問 | 追加する設定 |
   |---|---|---|
   | `develop_branch` が無いか null | 開発ブランチの名前。推奨は既定のブランチ | `repositories` の、そのリポジトリの項目の `develop_branch`。項目が無ければ、項目も追加する |
   | リポジトリの未登録（`is not in any project config`） | 「設定ファイルに追加する」か「追加せずに分解をやめる」か。説明に `develop_branch` の値を記載する | `repositories` の新しい項目 |

   項目の形は `{"owner": "example-org", "name": "example-app", "develop_branch": "main"}`
3. 答えを追加し、`project_get` に同じ入力で通し直す
4. 変更した設定ファイルのパスと、変更を commit していないことを伝えて、分解を続ける。commit するかは利用者が決める

設定ファイルの `owner` と作成先のリポジトリの owner が異なるときは、ボードに登録できない。両方の owner の名前を挙げてその旨を伝え、分解をやめる。
