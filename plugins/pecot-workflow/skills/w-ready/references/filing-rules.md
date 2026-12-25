# 起票の決まり

Step 3 で、題の番号と前提を決めるときに読む。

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
- スタック可は、前提の変更を作業するブランチか共有のテスト環境で動かして、実装と確認ができる前提
- スタック不可は、前提の変更が開発ブランチ（config の `develop_branch`）に入るまで、どちらでも実装か確認ができない前提。既定のブランチから配られる action や、公開したパッケージを使うときが該当する。本文の末尾に `## Waits for merge` の節と `- #N: 理由` の行が要る。行は `issue_check` が候補で返す
  - 別のリポの前提の行は、`- owner/repo#N: 理由` の形にする
- 共有のテスト環境は、プロジェクトの文書に実行の手順があるときだけ使う
