# Data Model: 公開サイトの要件を、計画で合意した Rule だけから作成する

## 要件

`.feature` の `Rule:` のうち、要件の識別子のタグがあるもの。`interface-spec requirements` が JSON の配列で返す。

| 欄 | 型 | 内容 |
|---|---|---|
| `id` | 文字列 | 要件の識別子。タグから `@` を除いた値（例: `req-012`） |
| `rule` | 文字列 | `Rule:` の後ろの文 |
| `feature` | 文字列 | `Feature:` の名前。要件を載せるページの主題の名前 |
| `category` | 文字列 | 要件の種類。`feature` が非機能要件の項目の名前なら `non-functional`、ほかは `functional` |
| `file` | 文字列 | リポのルートからの `.feature` のパス |
| `line` | 数 | `Rule:` の行 |
| `subject` | 主題 | 要件を載せるページの主題。`feature` と同じ名前の主題が無ければ、`.feature` を配置した製品か project |
| `scenarios` | シナリオの配列 | Rule の下の Scenario |

- `id` は、`libs/` を含むすべての `.feature` の中で一意（FR-004）
- すべての project の `.feature` の要件を返す（FR-001）
- 承認済みの計画にたどれず識別子を付与していない Rule と、Rule の外の Scenario は、収集しない

## 主題

| 欄 | 型 | 内容 |
|---|---|---|
| `kind` | 文字列 | `product`（製品）・`item`（MCP のツールか Action）・`skill`（スキル）・`project`（製品でない project） |
| `product` | 文字列 | 製品の名前（`targets.json` のキー）。スキルは `plugins/` の下のディレクトリの名前、`project` は `project.json` の `name` |
| `name` | 文字列 | 主題の名前。製品は `targets.json` のキー、MCP のツールと Action は `generated.json` の `name`、スキルは `skills/` の下のディレクトリの名前、`project` は `project.json` の `name` |

- `project` は、`feature` との比較に使用しない
- `.feature` を配置した製品も project も無い要件と、`feature` が 2 つ以上の主題に当たる要件があると、`interface-spec requirements` は場所を示して終了コード 1 で終わる

## シナリオ

| 欄 | 型 | 内容 |
|---|---|---|
| `name` | 文字列 | `Scenario:` の名前 |
| `level` | 文字列 | テストレベルのタグの値（`component`・`component-integration`・`system`・`system-integration`）。Feature のタグを受け継ぐ |
| `eval` | 真偽 | `@eval` のタグがあるか |

## 要件ごとの結果

テストレポートの作成のときに `test-report/requirements.json` に記載する。キーは要件の識別子、値は Allure の結果のうち、その識別子のタグ（`@req-<番号>`）がある結果の数。

| 欄 | 型 | 内容 |
|---|---|---|
| `<要件の識別子>` | 数 | その要件の結果の数。0 か、キーが無いときは結果が無い |

## 説明文

`interface-spec requirements` の出力の `features` に、説明文のある Feature を 1 件ずつ記載する。場所と書き方は [contracts/site-pages.md](contracts/site-pages.md) の「説明文」。

| 欄 | 型 | 内容 |
|---|---|---|
| `name` | 文字列 | Feature の名前。ツール・Action・ワークフロー・スキルの名前と同じ |
| `description` | 文字列 | `Feature:` の下の説明文。段落の間は空行 1 つにする |
| `subject` | 対象 | 説明文を表示するページの主題（`kind`・`product`・`name`） |

## テストレベルごとの決まり

[contracts/test-level-rules.md](contracts/test-level-rules.md) の表。行はテストレベル、列は「Rule のシナリオとしてだけ作成するか」と「サイトの要件からリンクするか」。
