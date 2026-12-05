# 既存設定検出の詳細

`/pecot-w:w-onboarding` の Step 1 で読むページ。既存の設定とボードを、次の 3 つの探し方で優先順位順に確かめ、一致した最初のものを有効にする。

## 設定を有効にする

設定やボードを有効にするときは、pecot-workflow の MCP ツール `project_activate` に、公式の MCP で読んだボードを `reads` で渡す。

| `reads` | 公式のツール |
|---|---|
| `project` | `projects_get`（`get_project`）。`project` に番号か設定ファイルを渡すとき |
| `projects` | `projects_list`（`list_projects`。全ページ）。`project` にタイトルを渡すとき |
| `fields` | `projects_list`（`list_project_fields`） |
| `views` | `projects_list`（`list_project_views`） |

## 1. 現在のリポジトリに設定がある

pecot-workflow の MCP ツール `project_list` を使う。

設定が複数あれば、決定のカードでどの設定を使うかを聞く。候補が 4 つを超えるときは、一覧を返信に書き、推奨の 3 つと「ほかを言葉で答える」を選択肢にする。設定ファイルの owner と番号のボードを、公式の MCP で読む。
`projects_get` の `get_project` と、`projects_list` の `list_project_fields`・`list_project_views` を使う。
`project_activate` に、設定の名前（`project`）と公式の MCP の読み取り結果（`reads`）を渡して有効にし、Step 3 へ進む。

## 2. 兄弟リポジトリに同一プロジェクトの設定がある

このスキルの base directory にある `scripts/detect-sibling-config.cjs` を動かし、その出力の行で決める。
作業ディレクトリは現在のリポジトリのままにし、base directory から組んだ絶対パスで打つ。
兄弟リポジトリは、スクリプトの出力だけで調べる。

```bash
node <このスキルの base directory>/scripts/detect-sibling-config.cjs
```

| 出力 | 対処 |
|---|---|
| `MATCH: <パス>` | そのファイルをコピーする |
| `複数見つかりました:` と、パスの一覧 | 決定のカードでどれを使うかを選ばせ、選んだファイルをコピーする。候補が 4 つを超えるときは、一覧を返信に書き、推奨の 3 つと「ほかを言葉で答える」を選択肢にする |
| `兄弟リポに一致する設定ファイルが見つかりませんでした` | 3 へ |
| `ERROR:` で始まる行 | その行の理由を利用者に伝え、3 へ |

コピーは次のとおり。コピーしたら `project_activate` を使い（`project: "<コピーしたファイル名（拡張子なし）>"`）、Step 3 へ進む。

```bash
mkdir -p .pecot/config/projects
cp <出力のパス> .pecot/config/projects/
```

## 3. GitHub のボード

pecot の欄を持つボードが GitHub 上にあるかを探す。決定のカードでホストとオーナーを聞く。推奨の値と「言葉で答える」を選択肢にする。答えを受けてから、公式の MCP の `projects_list`（`list_projects`）で、そのオーナーのボードを全ページ読む。

ボードごとに `projects_list`（`list_project_fields`）で欄を読み、`pecot-status` の欄があるボードを決定のカードで選ばせる。候補が 4 つを超えるときは、一覧を返信に書き、推奨の 3 つと「ほかを言葉で答える」を選択肢にする。
選んだボードを `projects_get`（`get_project`）と `projects_list`（`list_project_views`）でも読む。
`project_activate` に、番号（`project: "<番号>"`）・`host`・`owner`・`owner_type` と、読んだ結果（`reads`）を渡して有効にし、Step 3 へ進む。

## 既存設定が見つからなかった場合

Step 2 へ進む。

## ボードのレーンの確認

1・2・3 のどれかで有効にしたら、ボードに `pecot-lane` があるかを見てから Step 3 へ進む。

1. 読んだ `fields` に `pecot-lane` が無ければ、決定のカードで、ボードを領域のレーンで分けるかを聞く（選択肢例: 分ける・分けない）
   - 分けるなら、Step 2 と同じく `lanes` の値を決め、Step 2 の「フィールドとビューの作成」の手順で `pecot-lane` を足す
   - 欄を足したら、`project_activate` を読み直した `fields` で呼び直す
2. `pecot-lane` があれば、聞かずに Step 3 へ進む
