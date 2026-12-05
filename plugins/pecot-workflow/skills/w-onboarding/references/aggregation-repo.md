# Epic 集約リポ設定の詳細

`/pecot-w:w-onboarding` の Step 3 で読むページ。集約リポジトリ (`aggregation_repo`) を設定すると、w-backlog が Epic をそのリポに作成する。pecot-workflow の MCP ツール `issue_check` は、Epic を集約リポジトリの外に作成しようとすると警告する。

## 4.0 現状確認

pecot-workflow の MCP ツール `project_get` を使う（`key: "aggregation_repo"`）。

- 未設定なら Step 3 の Q1 の選択肢は通常 3 つにする。
- 既設定なら Q1 に「今のまま」を追加する。以降で設定を上書きするときは `yes: true` を付与する。付与しなくても上書きされる。`yes` は警告の末尾のヒントを非表示にする。
  設定には pecot-workflow の MCP ツール `project_set` を使う（`key: "aggregation_repo"`・`value`・`yes: true`）。

## 4.1 Q1: 方針選択

決定のカードで聞く。質問は「Epic の集約方針（Epic の作成先を 1 リポにするか）」にする。

| 選択肢の名前 | 動作 |
|:---|:---|
| 既存のリポジトリ | 登録済みのリポ、または任意の owner/repo を集約リポジトリとして宣言する（4.2a へ） |
| 使わない | Epic は都度作成先のリポを決める。後から設定を変更できる（Step 4 へ） |
| 新規作成する | `<project>-roadmap` などの専用リポを作成して集約に設定する（4.2b へ） |
| 今のまま | 既設定のまま変更しない（Step 4 へ）。4.0 で設定済みを検出したときだけ提示する |

推奨は既存のリポジトリ。理由: 作成先がそろい、運用者ごとのブレが減る。

## 4.2a 既存のリポジトリを指定する

pecot-workflow の MCP ツール `board_show` を使って、登録済みのリポジトリから候補を取得する。

決定のカードで、利用者が集約リポジトリにするリポジトリを聞く。選択肢は登録済みのリポ（例: `<owner>/<repoA>`・`<owner>/<repoB>`）と「ほかを言葉で答える」にする。
候補が 4 つを超えるときは、一覧を返信に書き、推奨の 3 つと「ほかを言葉で答える」を選択肢にする。「ほかを言葉で答える」の動きの欄には登録済み以外の `owner/repo` をスレッドに書いてもらう旨を書く。

選択結果で設定する。`project_set` を使う（`key: "aggregation_repo"`・`value: "<owner/repo>"`）。

4.0 で既設定を検出済なら `yes: true` を付与する。

→ 4.3 へ。

## 4.2b 新しいリポジトリを作成する

決定のカードを 2 枚、順に提示する。リポ名の答えを受け取ってから、可視性を聞く。

カード 1: リポジトリ名。質問は「集約リポジトリの owner/repo を決めてください。」にする。

| 選択肢の名前 | 動作 |
|:---|:---|
| プロジェクト名のリポジトリ | `<owner>/<project>-roadmap` という名前の専用ロードマップリポを作成する |
| 言葉で答える | 名前（例: `<owner>/roadmap`）をスレッドに書いてもらう |

推奨はプロジェクト名のリポジトリ。理由: プロジェクトとの対応が名前で分かる。

カード 2: 可視性。質問は「新規リポの可視性はどれにしますか。」にする。

| 選択肢の名前 | 動作 |
|:---|:---|
| private | プロジェクト関係者のみに限る |
| public | 誰でも閲覧できる |
| internal | organization のメンバーのみ閲覧できる（org 配下のみ） |

推奨は private。理由: 関係者以外に Epic を見せずに済む。

答えを使って、次の 4 つをこの順序で実行する。

1. 公式の MCP の `create_repository` でリポを作成する（`name`・`private`・`autoInit: true`。owner が組織なら `organization` も渡す）
   - `internal` を選んだときは、`create_repository` では作成できない。利用者に `https://<host>/new` で、owner と名前を指定し、可視性を Internal にし、README を追加して作成してもらう。リポの作成を頼んだ後、決定のカードで作成し終えたかを聞いて待つ（選択肢例: 作成した・中止する）。中止するの答えなら、2〜4 を飛ばす
2. pecot-workflow の MCP ツール `project_link` を使う（`repo: "<owner/repo>"`・`develop_branch: "main"`）
3. github-ops の `project-link` で、リポをボードにつなぐ（`params` に `project`・`repo`）。手順は「github-ops で書く」
4. `project_set` を使う（`key: "aggregation_repo"`・`value: "<owner/repo>"`）

- README が無い空リポは clone できず、以降の Epic 作成も失敗しやすいので、`autoInit: true` で空リポを避ける。
- 4.0 で既に集約リポジトリが設定済みの場合、4 つ目の呼び出しに `yes: true` を足す。
- 新規リポは集約（ロードマップ）専用なので、`release_branch` を省く。

## 4.3 確認

`project_get` を使う（`key: "aggregation_repo"`）。

意図した `owner/repo` が入っていれば Step 4 へ進む。
