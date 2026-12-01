# Issue/PR フロー基本ルール

`/pecot-w:w-quick` / `/pecot-w:w-ready` / `/pecot-w:w-issueize` / `/pecot-w:w-backlog` が対象。
これらの Issue 起票に共通する、判定ルールを定める。
判定ルールは 4 つあり、作るリポ・親 Epic・題の番号と前提・テンプレート選択を扱う。
着手前のセッションスコープ前提（§5）と、着手後の変更対象リポジトリ限定（§6）も、このファイルが定義元になる。
AI は推測で埋めない。ここで定義される手順に従い、ユーザー指示とツールの結果を組み合わせて決定する。

## 1. 作るリポ（`owner`・`repo`）の決定

Epic と、task / bug / tracker で挙動が異なる。
作るリポは、テンプレートの frontmatter の `owner`・`repo` に書く。公式の MCP の `issue_write` に渡す引数と同じ名前だ。

| 種類 | 作るリポの決まり方 |
|------|-----------------|
| Epic | `aggregation_repo` が設定済みなら **そこに集約する**。例外時のみ、ほかのリポを書く。pecot-workflow の MCP ツール `issue_check` は警告を出して通す |
| 通常 Issue（task / bug） | **実装が行われるリポ** を書く。Epic が aggregation_repo に置かれていても、その配下のサブタスクは aggregation_repo に作らない |
| Tracker | task と同じく実装リポに作り、aggregation_repo に寄せない。security alert の Tracker は、pecot の action の tracker-sync が、`source` を `security` にして実装リポに立てる |

Epic は「プロジェクト全体の進捗把握 / 親子追跡」のため集約リポに寄せる。一方サブタスクは
実装コードが置かれるリポに作ることで、PR や branch と同じ場所で追跡できる。両者を混同すると
aggregation_repo が雑多な実装サブタスクで埋まり、Epic の俯瞰性が失われる。

ユーザー指示が無い時の確認手順:

1. pecot-workflow の MCP ツール `project_get` を使い（`key: "aggregation_repo"`）、集約リポを取得
2. 集約リポと実装リポが異なる場合、サブタスクは実装リポを書く
3. どちらに作るべきか判断材料が無い場合は AskUserQuestion で確認する（推測で埋めない）

`owner`・`repo` が空のときは、`issue_check` が外れと返す。

## 2. 親 Epic（`parent_owner`・`parent_repo`・`parent_issue_number`）

親 Epic は、frontmatter の `parent_owner`・`parent_repo`・`parent_issue_number` に書く。公式の MCP の `issue_write`（`create`）の引数と同じ名前だ。
集約リポに置いた Epic の配下に、別リポのサブタスクを作るとき（典型的な pecot 運用）も、Epic のリポを `parent_owner`・`parent_repo` に書く。

親 Epic は、作るときに `issue_write` の `parent_*` で付く。`issue_fields` を書いたときだけ、`issue_write` が `parent_*` と一緒に受けないので、作った後に `sub_issue_write` で付ける。
手順は [GitHub に公式の MCP と github-ops で書く](github-write.md)。

## 3. 題の番号と前提

### 題の番号

task / bug の題は、親 Epic の配下のサブタスクの通し番号を持つ。番号は、エージェントが題に書く。
`{order}` は、2 桁に満たなければ 0 で埋めた値（例: `3` は `03`）を指す。形式は次のとおり。

```
[Task] #{epic}-{order}: <title>
[Bug] #{epic}-{order}: <title>
```

番号の決め方:

- 親 Epic の sub-issue を、公式の MCP の `issue_read`（`get_sub_issues`）で読む。OPEN / CLOSED を問わず、題で使っている番号の最大の次から振る
- 再利用はできない（CLOSED でも空き番号にしない）
- 一括で作るときは、ファイルの順に振る。段（依存グラフの層）は表さない。前後関係は、前提（`blocked_by`）で書く
- 枝の文字の付いた既存の番号（`18a` など）は、数字の部分で数える。新しく枝の文字を付けない

`issue_check` は、読んだ sub-issue の題と比べ、題の形・番号の重複・番号の再利用を外れとして返す。

Epic と Tracker の題は、`[Epic]`・`[Tracker]` で始める。

### 前提（`blocked_by`）と種類

前提は、Issue ファイルの `blocked_by` に書く。1 要素が 1 つの前提で、次のキーを持つ。

| キー | 内容 |
|---|---|
| `issue` | 必須。同じ一括で作るファイルのキー（ファイル名から拡張子を除いたもの）、または `owner/repo/N` |
| `wait` | `stack`（既定）か `merge` |
| `reason` | `wait: merge` のとき必須。前提の表の `理由` の文をそのまま写す。改行しない |

- 前提にされるファイルを、それを待つファイルより前に並べる。後ろを指す前提と輪は、`issue_check` が外れとして返す
- `stack`（スタック可）は、前提の変更を、手元のブランチか試験環境で動かして、実装と確認ができる前提。前提の PR の上にスタックして着手できる
- `merge`（スタック不可）は、前提の変更が開発ブランチに入っていないと、手元のブランチと試験環境のどちらでも、実装か確認ができない前提。開発ブランチは config の `develop_branch`（trunk-based では main）。既定のブランチから配られるもの（action・公開したパッケージ）を使うときや、リリースの後の実物で確かめるときが当たる
  - 本文の末尾に `## Waits for merge` の節が要る。行は `- #N: 理由` の形。起票では `issue_check` が書く行を候補で返し、前提の付け外しでは `issue_dependency_check` が直した本文を返す
- 試験環境は、開発ブランチに入れる前の変更を動かして確かめる場所。プロジェクトの文書に、その場所で動かす手順があるときだけ使う。無いときは、手元のブランチだけで判断する
- 置く列（`pecot-status`）は、前提があれば `Blocked`、無ければ `Ready`。`issue_check` が `project_fields` の値を確かめる
- 投稿の後の前提の見直しは、利用者が決める。エージェントの判断で前提を外さない

## 4. テンプレート選択

テンプレートの場所: `cli/templates/issue/{task,bug,epic,tracker,task-implement}.md`

スキル ↔ テンプレート対応:

| スキル | テンプレート | 用途 |
|--------|-------------|------|
| `/pecot-w:w-backlog` | `epic.md` | Epic を 1 件作成し Backlog 配置 |
| `/pecot-w:w-ready` | `task.md` / `bug.md` | Epic または Tracker 配下のサブタスクを 1 件作成し、前提に応じて Ready か Blocked に配置 |
| `/pecot-w:w-issueize` | `task-implement.md`（または `task.md`） | 計画ファイル（speckit の tasks.md 等）の各フェーズを一括 Issue 化 |
| `/pecot-w:w-quick` | `task.md` / `bug.md` | ユーザー指示が来た直後に小タスクを Issue 化 + ブランチ作成まで一気に進める |

`task.md` / `bug.md` の使い分け:

- `task.md`: 新機能・改善・リファクタ・タスク追加など、**達成したい状態** が主軸
- `bug.md`: 既存挙動が期待値と乖離している事象の修正。**Problem（Expected / Actual を対置する表 + Repro）** が主軸

`tracker.md` は、複数の作業を束ねる Tracker を起こすときのテンプレで、Backlog に置く。
security alert の Tracker は、このテンプレを通らない。本文は pecot の action の tracker-sync が作る。

`task-implement.md` は w-issueize 固有の「実装フェーズを順に展開する」フォーマットで、
通常の単発起票では使わない。

各テンプレ本文の `<!-- フィールド: -->` ブロックには、このファイルへの参照行が入っている。
このファイルの場所は `skills/w-help/references/issue-flow-rules.md`。
テンプレートの resource を写したファイルを見れば、AI は判定基準に辿り着ける。

### 起票時の既定 status

本節は §4「テンプレート選択」の一部で、各テンプレで起票したときの既定 status を扱う。

計画起票（w-backlog / w-ready / w-issueize）は、型の既定の status で起票する。置く列は、frontmatter の `project_fields` に書く。
既定は task/bug=ready（`blocked_by` があれば blocked）、epic=backlog、tracker=backlog。
`issue_check` は、型の既定以外の status を外れとして返す。
これらは未着手の置き場であり、着手時にスキルがカードを `Active` へ動かす。手順は [`github-write.md`](./github-write.md) の「作業を始める」。

テンプレートを通さない自由形式の起票（w-quick・w-breakdown）も、task/bug を型の既定の status で起票する。
即着手フロー（w-quick）も、起票の直後に同じ手順でカードを `Active` へ動かす。
`Active` へ動かすのは、どの起票でも「作業を始める」の手順だけ。

## 5. セッションスコープ（着手前の前提）

pecot は **1 WT = 1 セッション = 1 Issue = 1 リポ** を前提に状態を持つ。並行作業は別 WT で行う。

作業中の Issue の求め方:

- git の remote（origin、無ければ最初）のリポと、ブランチ名の末尾の `/<番号>` から求める。ファイルには記録しない
- Issue に紐づくブランチの名前は、末尾が `/<Issue番号>` になる。名前はスキルの指示で組み、`branch_check` が確かめる
- remote が無い、または末尾が番号でない（`main` など）ときは、作業中の Issue は無い。ボード Status 列の Active とは別レイヤ。詳細は [`flags.md`](./flags.md)。

ツールのガード（この表が最終の基準）は次のとおり。
着手の決まりは、ブランチを作る前に `branch_check` が確かめる。`session_start` は着手の記録を手元に書くだけで、確かめない。
手順は [`github-write.md`](./github-write.md) の「作業を始める」にある。

| 違反 | 検出箇所 | 結果（`problems` の `code` / github-ops の `error.kind`） | 対処 |
|------|----------|----------|----------|
| `base` を省いた。初めは省いて通すので、毎回この行になる | `branch_check` | `required`（`field` は `base`） | エージェントが `candidates` の値を `base` にして通し直す。`candidates` が無い（開発ブランチが設定に無い）ときは、利用者に示して止まる |
| `base` がスタック先のブランチと違う | `branch_check` | `base-mismatch` | エージェントが `candidates` の値を `base` にして通し直す |
| 作業ディレクトリの git の remote が、Issue のリポと違う | `branch_check` | `repository-mismatch` | 利用者に示して止まる。Issue のリポの clone で作業する。セッションのディレクトリが別のリポなら、以降のツールすべてに、その clone を `directory` で渡す |
| Issue のリポが、プロジェクトの設定に無い | `branch_check` | `not-in-project` | 利用者に示して止まる。`project_link` でリポをつなぐか、`project` で設定を選ぶかは利用者が決める |
| Issue が閉じている | `branch_check` | `issue-closed` | 利用者に示して止まる。開き直すかは利用者が決める |
| 前提が残っていて、スタックもできない | `branch_check` | `prerequisite-open` | 利用者に示して止まる。前提を外さない。見直すかは利用者が決める |
| 判定に要る読み取りが `reads` に無い | `branch_check` | `read-required` | 利用者に示して止まる。項目の `message` に、足りない公式の MCP の読み取りがある |
| ブランチ名の末尾が `/<Issue番号>` でない | `branch_check` | `branch-name` | 利用者に示して止まる |
| `branch_check` の後に、`base` のブランチが無くなった | github-ops の `link-branch` | 結果の JSON の `error.kind` が `github-not-found` | 利用者に示して止まる。`issue_read` から読み直し、`branch_check` からやり直す |

状況を着手前に把握したいときは、pecot-workflow の MCP ツール `session_show` を使う。作業中の Issue と、その OPEN/CLOSED が分かる。

未コミット差分の扱いはツールのガード対象外（git status の判断は AI / 人間に委ねられる）。`git status` で前 Issue 由来の差分が残っていれば commit / stash / 破棄で clean にしてから着手する。

関連: [`w-pr/references/after-merge.md`](../../w-pr/references/after-merge.md) / [`flags.md`](./flags.md)。

## 6. 変更対象のリポジトリ限定（越境ガード）

計画・実装で変更するファイルは、作業中の worktree の remote のリポ内に限定する。
§5 が「着手してよい状態か」を扱うのに対し、本節は着手後に「どこまで触ってよいか」を扱う。

判定手段:

- git の remote（origin、無ければ最初）の owner/repo を見る
- `session_show` を使って、作業中の Issue と状態を確認する

他リポの変更が必要になった場合の手順:

1. **当該リポのファイルを編集しない**。「一旦編集して `git diff` を取る」は越境編集の
   実行そのもので、他リポの作業ツリーを dirty にするため diff 取得目的でも行わない
2. 変更内容は書き起こした unified diff として `.pecot/work/<Issue番号>/<slug>.patch` に退避する
3. 当該リポへの Issue 起票を提案する（起票するかはユーザーが判断する）

他リポへの dirty 残置・直接 commit はいずれも不可。持ち越す手段はパッチ退避だけ。

例外はユーザーの明示指示がある場合のみで、そのときは対象リポの WT へ移って作業する
（現 WT からは編集しない）。§5 のツールのガードと同様、例外はユーザーの明示指示に限り、
AI 側で例外を作らない。
