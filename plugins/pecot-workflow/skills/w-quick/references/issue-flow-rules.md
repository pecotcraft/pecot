# Issue/PR フロー基本ルール

Step 1 で起票するリポと置く列を決めるときと、Step 4 の計画で変更するリポを決めるときに読む。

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

## 既定のステータス

テンプレートを通さない自由形式の起票も、task/bug を型の既定の status で起票する。既定は task/bug=ready（`blocked_by` があれば blocked）になる。
`issue_check` は、型の既定以外の status を外れとして返す。
このスキルは起票の直後に、Step 2 のブランチ作成でカードを `Active` へ動かす。

## 変更対象のリポジトリ限定（越境ガード）

計画・実装で変更するファイルは作業中の worktree の remote のリポ内に限定する。
着手前の条件が「着手してよい状態か」を扱うのに対し、本節は着手後に「どこまで触ってよいか」を扱う。

判定手段は次の 2 つ。

- git の remote（origin、無ければ最初）の owner/repo を取得する
- `session_show` を使って、作業中の Issue と状態を確認する

他リポの変更が必要になったときの手順は次のとおり。

1. 変更内容は当該リポの外で unified diff に書き起こし、`.pecot/work/<Issue番号>/<slug>.patch` に退避する。当該リポの作業ツリーは diff を作成する目的でも編集しない
2. 当該リポへの Issue 起票を提案する（起票するかはユーザーが判断する）

他リポの変更を持ち越す手段はパッチ退避だけにする。

ユーザーの明示指示があるときだけ、対象リポの WT へ移って作業する（編集は移った WT で行う）。
