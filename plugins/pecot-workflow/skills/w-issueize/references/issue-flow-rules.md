# Issue/PR フロー基本ルール

Step 3 で、Issue のファイルに、起票するリポ・親 Epic・題の番号・前提・テンプレートを書くときに読む。

## 作成先のリポジトリ（`owner`・`repo`）の決定

Epic と、task / bug / tracker で、作るリポの決め方が異なる。
作るリポはテンプレートの frontmatter の `owner`・`repo` に書く。公式の MCP の `issue_write` に渡す引数と同じ名前になる。

| 種類 | 作成先のリポジトリの決まり方 |
|------|-----------------|
| Epic | `aggregation_repo` が設定済みなら **そこに集約する**。例外時のみ、ほかのリポを書く。pecot-workflow の MCP ツール `issue_check` は警告を出して通す |
| 通常 Issue（task / bug） | **実装が行われるリポ** を書く。Epic が aggregation_repo に起票されていても、その配下のサブタスクは実装リポに作る |
| Tracker | task と同じく実装リポに作る。security alert の Tracker は、pecot の action の tracker-sync が、`source` を `security` にして実装リポに立てる |

ユーザー指示が無いときは、次の手順で決める。

1. pecot-workflow の MCP ツール `project_get` を使い（`key: "aggregation_repo"`）、集約リポを取得
2. 集約リポと実装リポが異なる場合、サブタスクは実装リポを書く
3. どちらに作るか判断材料が無い場合は、決定のカードで聞く

`owner`・`repo` が空のときは、`issue_check` が外れと返す。

## 親 Epic（`parent_owner`・`parent_repo`・`parent_issue_number`）

親 Epic は frontmatter の `parent_owner`・`parent_repo`・`parent_issue_number` に書く。公式の MCP の `issue_write`（`create`）の引数と同じ名前になる。
集約リポに起票した Epic の配下に、別リポのサブタスクを作るとき（典型的な pecot 運用）も、Epic のリポを `parent_owner`・`parent_repo` に書く。

親 Epic は、サブタスクを作るときに `issue_write` の `parent_*` で付く。`issue_fields` を書いたときだけ、`issue_write` が `parent_*` と一緒に受け付けないので、サブタスクを作った後に `sub_issue_write` で付ける。

## タイトルの番号と前提条件

### タイトルの番号

task / bug の題は親 Epic の配下のサブタスクの通し番号を持つ。番号は、エージェントが題に書く。
`{order}` は、2 桁に満たなければ 0 で埋めた値（例: `3` は `03`）を指す。形式は次のとおり。

```
[Task] #{epic}-{order}: <title>
[Bug] #{epic}-{order}: <title>
```

番号の決め方は次のとおり。

- 親 Epic の sub-issue を、公式の MCP の `issue_read`（`get_sub_issues`）で読む。OPEN / CLOSED を問わず、題で使っている番号の最大の次から割り当てる
- 使った番号は CLOSED でも使用済みとして数える
- Issue を一括で作るときは、ファイルの順に番号を割り当てる。前後関係は前提（`blocked_by`）で書く
- 枝の文字の付いた既存の番号（`18a` など）は、数字の部分で数える。新しい番号は数字だけにする

`issue_check` は、読んだ sub-issue の題と比べ、題の形・番号の重複・番号の再利用を外れとして返す。

Epic と Tracker の題は `[Epic]`・`[Tracker]` で始める。

### 前提（`blocked_by`）と種類

前提は Issue ファイルの `blocked_by` に書く。1 要素が 1 つの前提で、次のキーを持つ。

| キー | 内容 |
|---|---|
| `issue` | 必須。同じ一括で作るファイルのキー（ファイル名から拡張子を除いたもの）、または `owner/repo/N` |
| `wait` | `stack`（既定）か `merge` |
| `reason` | `wait: merge` のとき必須。前提の表の `理由` の文をそのまま 1 行で写す |

- 前提にされるファイルを、それを待つファイルより前に並べる。後ろを指す前提と輪は、`issue_check` が外れとして返す
- `stack`（スタック可）は前提の変更を手元のブランチか共有のテスト環境で動かして、実装と確認ができる前提。前提の PR の上にスタックして着手できる
- `merge`（スタック不可）は、前提の変更が開発ブランチに入っていないと、手元のブランチと共有のテスト環境のどちらでも、実装か確認ができない前提。開発ブランチは config の `develop_branch`（trunk-based では main）。既定のブランチから配られるもの（action・公開したパッケージ）を使うときや、リリースの後の実物で動作を確かめるときが該当する
  - 本文の末尾に `## Waits for merge` の節が要る。行は `- #N: 理由` の形。起票では `issue_check` が書く行を候補で返し、前提の付け外しでは `issue_dependency_check` が直した本文を返す
- 共有のテスト環境は、開発ブランチにマージする前の変更を動かせる、ローカルの外のテスト環境。プロジェクトの文書に、その場所で実行する手順があるときだけ使う。無いときは、手元のブランチだけで判断する
- Issue のカードを配置する列（`pecot-status`）は、前提があれば `Blocked`、無ければ `Ready`。`issue_check` が `project_fields` の値を確かめる
- 投稿の後の前提の見直しは、利用者が決める

## テンプレート選択

テンプレートの場所は `cli/templates/issue/{task,bug,epic,tracker,task-implement}.md`。

スキルとテンプレートの対応は次のとおり。

| スキル | テンプレート | 用途 |
|--------|-------------|------|
| `/pecot-w:w-backlog` | `epic.md` | Epic を 1 件作成し Backlog 配置 |
| `/pecot-w:w-ready` | `task.md` / `bug.md` | Epic または Tracker 配下のサブタスクを 1 件作成し、前提に応じて Ready か Blocked に配置 |
| `/pecot-w:w-issueize` | `task-implement.md`（または `task.md`） | 計画ファイル（speckit の tasks.md 等）の各フェーズを一括 Issue 化 |
| `/pecot-w:w-quick` | `task.md` / `bug.md` | ユーザー指示が来た直後に小タスクを Issue 化 + ブランチ作成まで一気に進める |

`task.md` と `bug.md` は次のように使い分ける。

- `task.md`: 新機能・改善・リファクタ・タスク追加など、**達成したい状態** が主軸
- `bug.md`: 既存挙動が期待結果と乖離している事象の修正。**Problem（Expected / Actual を対置する表 + Repro）** が主軸

`tracker.md` は、複数の作業を束ねる Tracker を作成するときのテンプレートで、Backlog に配置する。
security alert の Tracker の本文は、pecot の action の tracker-sync が作る。

`task-implement.md` は w-issueize 固有の「実装フェーズを順に展開する」フォーマットで、一括の起票に使う。

### 既定のステータス

計画起票（w-backlog / w-ready / w-issueize）は、型の既定の status で起票する。Issue のカードを配置する列は frontmatter の `project_fields` に書く。
既定は task/bug=ready（`blocked_by` があれば blocked）、epic=backlog、tracker=backlog。
`issue_check` は、型の既定以外の status を外れとして返す。
これらは未着手の置き場であり、着手時にスキルがカードを `Active` へ動かす。
