# Issue/PR フロー基本ルール

Step 3・4 で、起票するリポ・親・題の番号・前提・テンプレートを決めるときに読む。

## 作成先のリポジトリ

`owner`・`repo` には、実装するリポを書く。親の Epic が別のリポ（`aggregation_repo`）にあっても同じにし、親のリポは `parent_owner`・`parent_repo` に書く。

## タイトルの番号

題は `[Task] #{epic}-{order}: <title>` か `[Bug] #{epic}-{order}: <title>` にする。`{order}` は 2 桁で、親の sub-issue（閉じたものを含む）の題で使っている番号の最大の次にする。`18a` のような番号は数字の部分で数える。
親の無い Issue は、番号を付けずに `[Task] <title>` か `[Bug] <title>` にし、`parent_*` を省く。

## 前提（`blocked_by`）と種類

| キー | 内容 |
|---|---|
| `issue` | `owner/repo/N` |
| `wait` | `stack`（スタック可。既定）か `merge`（スタック不可） |
| `reason` | `wait: merge` のとき必須。待つ理由の 1 文 |

- Issue のカードを配置する列（`pecot-status`）は、前提があれば `Blocked`、無ければ `Ready`。frontmatter の `project_fields` に書く
- スタック可は、前提の変更を手元のブランチか共有のテスト環境で動かして、実装と確認ができる前提
- スタック不可は、前提の変更が開発ブランチ（config の `develop_branch`）に入るまで、どちらでも実装か確認ができない前提。既定のブランチから配られる action や、公開したパッケージを使うときが該当する。本文の末尾に `## Waits for merge` の節と `- #N: 理由` の行が要る。行は `issue_check` が候補で返す
- 共有のテスト環境は、プロジェクトの文書に実行の手順があるときだけ使う

## テンプレートの選択

- `task`: 新機能・改善・リファクタなど、達成したい状態が主軸の作業
- `bug`: 既存の動作が期待結果と違う事象の修正
