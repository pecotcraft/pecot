# ボードステータス

ボードの列の意味の質問へ回答するときと、w-active・w-quick・w-pr が列を動かす前に読む。

## 進行のフィールド

| ステータス | 用途 |
|-----------|------|
| Backlog | Epic・Tracker置き場（直接作業しない） |
| Pending | 人が後回しにした（Epic／タスク）。人だけが出し入れする |
| Blocked | 前提を待っているタスク。pecot が置き、pecot が外す |
| Ready | 今、着手できるタスク |
| Active | 作業中（作業開始時に設定する） |
| In Review | PR が出ている |
| Archived | 手動退避（完了はStatusフィールドで管理） |

### Pending・Blocked・Ready の違い

| | Pending | Blocked | Ready |
|---|---|---|---|
| 置く理由 | 人が、今はやらないと決めた | タスクを進める予定だが、前提（先に終える Issue、マージ待ちの PR）を待っている | 今、着手できる |
| 操作する主体 | 人だけ | pecot だけ | pecot |
| 移動の条件 | 人がカードを別の列へ動かしたとき | 前提がそろい、着手できると判定されたとき | 着手の操作で Active に移ったとき。前提が崩れたときは Blocked に戻る |

- 列を動かすものは 2 つある
  - pecot の操作: 着手・PR の作成・片付けなどが、その場で列を動かす
  - ワークフロー: pecot の action の board-sync を GitHub Actions で実行し、ボード全体を判定に合わせて、列と札を直す。w-pr の待ち受けの無い画面でのマージ・blocked by の付け外し・カードの手での移動で、ずれたものが対象になる
    - 置くかは任意で、置き方は「ボードを自動で修正するワークフロー」にある
- pecot-workflow の MCP ツール `board_show` は列を動かさない。判定と食い違いそうな Issue があると、件数と直し方の案内を警告で返す
- `Ready` には着手できるタスクだけを置き、前提を待つタスクは `Blocked` に置く

## 既定の Status

| ステータス | 用途 |
|-----------|------|
| Todo | 作業が残っている |
| In Progress | 着手済みで PR がある |
| Done | 完了 |
| Needs Attention | 人の対応か判断を待っている。pecot が置く。w-active・w-quick は、計画の承認を待つ間に置き、承認を受けたら「計画の承認の後の Status」のとおりに変更する |

### 計画の承認の後の Status

w-active・w-quick は、計画の承認を受けたら、Issue に開いた PR がリンクされているかで `Status` を決める。

1. `issue_read`（`get`）で Issue を読み直す
2. `closed_by_pull_requests` の `references` に、`state` が `OPEN` の PR があれば `In Progress`、無ければ `Todo` にする
   - `closed_by_pull_requests` が無いときは、`list_pull_requests` で、Issue に紐づくブランチの開いた PR を読んで決める
   - `references` に `OPEN` の PR が無く、`total_count` が `references` の件数より多いときも、`list_pull_requests` で読んで決める
   - `list_pull_requests` には、`head` に `<owner>:<Issue に紐づくブランチ>`、`state` に `open` を渡す
3. [GitHub に公式の MCP と github-ops で書く](github-write.md) の「ステータスを変更する」の手順で書き込む。ボードに値が無ければ、書かずに進む

## 領域のレーン（`pecot-lane`）

`pecot-lane` は、作業の領域を表す single select のフィールドです。ボードの `Lanes` のビューが列を `pecot-status`、横のレーンを `pecot-lane` に分けて表示し、着手できるタスクの無い領域を示します。

- 値は利用者が決める。プラグイン・チーム・サービスなど、作業を分けたい単位にする。GitHub の画面に出るので、英語の名前にする
- 値は pecot-workflow の MCP ツール `project_check`（`fields`）の `lanes` で渡す。`project_check` に `lanes` を渡したときだけ、既存の値を残して、足りない値を `problems` に挙げる。
  足すのは github-ops の `project-fields`（「トラブルシューティング」の「ボードのフィールドを追加・修正する」）
- `Lanes` のビューは github-ops の `project-view` で作り、結果の `url` で開く。`params` は次の形にする

  ```text
  {"project": <ボードの番号>, "name": "Lanes", "column": "pecot-status", "row": "pecot-lane"}
  ```

- 値の無い Issue はビューの「No pecot-lane」のレーンに入る

## フィールドの値が無いとき

`Blocked` と `Needs Attention` はあれば使う値です。無いボードでは、pecot は列を動かさずに進みます。

値を足すときは、「トラブルシューティング」の「ボードのフィールドを追加・修正する」の手順で足す。
