# 設定ファイルへの設定の追加

Step 3 で `branch_check` が、開発ブランチの未設定か、リポジトリの未登録を返したときに読む。

設定ファイルは、`.pecot/config/projects/` にあるプロジェクトの設定の JSON を指す。値は利用者が決め、エージェントが設定ファイルを直接変更する。

## 追加する項目

| `branch_check` の結果 | 利用者への質問 | 設定ファイルに追加する項目 |
|---|---|---|
| `develop_branch is not set for <owner/repo>` の文がある | そのリポジトリの開発ブランチの名前 | `repositories` の、そのリポジトリの項目の `develop_branch` |
| `code` が `not-in-project` で、`message` に `<owner/repo> is not in` がある | 設定ファイルにリポジトリを追加するか | `repositories` の新しい項目（`owner`・`name`・`develop_branch`） |

両方の結果があるときは、リポジトリを追加する行に従う。

## 追加の手順

1. 変更する設定ファイルを決める。`message` に設定ファイルのパスがあれば、そのファイルにする。無ければ、pecot-workflow の MCP ツール `project_get` を `key` なしで呼び、結果の `configPath` のファイルにする
2. リポジトリを追加するときは、設定ファイルの `owner` と、Issue のリポジトリの owner を比べる。owner が異なるときは、「owner が異なるとき」の節に従う
3. 表の内容を決定のカードで聞く
   - 開発ブランチの名前は、リポジトリの既定のブランチを推奨の選択肢にする
   - リポジトリの追加は、「設定ファイルに追加する」と「追加せずに着手をやめる」の 2 つから選んでもらう。追加する項目の `develop_branch` の値を、選択肢の説明に記載する
4. 答えの値を設定ファイルに追加する。ほかの項目の値は変更しない
5. `branch_check` に同じ入力で通し直し、表の結果が消えたことを確かめる。残っていれば、追加した項目の名前と位置を修正する
6. 変更した設定ファイルのパスと、変更を commit していないことを返信に記載する。変更を commit するかは利用者が決める
7. `branch_check` の次の手順に進む

`repositories` の項目は、次の形にする。

```json
{
  "owner": "example-org",
  "name": "example-app",
  "develop_branch": "main"
}
```

## owner が異なるとき

GitHub のボードにつなげるリポジトリは、ボードと同じ owner のリポジトリだけになる。
設定ファイルの `owner` のボードには Issue のリポジトリを登録できないことを、両方の owner の名前を挙げて返信に記載し、着手をやめる。
