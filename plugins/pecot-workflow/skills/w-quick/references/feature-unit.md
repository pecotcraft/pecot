# Feature の単位と名前

調査で変更する機能の `.feature` を探す場面と、実装で計画の Rule を写す場面で読む。
リポに Feature の単位と名前の決まりがあれば、その決まりに従う。無ければ、次の決まりに従う。

## Feature の種類

Feature は、project ごとに 1 セット作成する。project は、ビルドとテストの単位（nx の project、`package.json` のあるパッケージなど）を指す。
1 セットは、次の 3 種類の要件の Feature にする。

| 要件の種類 | Feature に記載する Rule | Feature の数 | Feature の名前 |
|:---|:---|:---|:---|
| 個別の機能要件 | 1 つの機能だけの機能要件 | 機能 1 つにつき 1 つ | 機能の名前 |
| 共通の機能要件 | 複数の機能に共通する機能要件 | 項目 1 つにつき 1 つ | 項目の名前 |
| 非機能要件 | 非機能要件 | 項目 1 つにつき 1 つ | 項目の名前 |

- 機能は、利用者が使うものを 1 つと数える。例: 画面・API・CLI のコマンド・スキル・MCP サーバのツール
- 機能の一部だけの Feature と、製品の名前の Feature は作成しない
- 非機能要件の Rule は、例で結果を確かめられる振る舞いとして記載する
- 1 つの Feature の Rule は、1 つの `.feature` に記載する
- 共通の機能要件と非機能要件の Feature は、「項目の一覧」の項目だけにし、記載する Rule があるときに作成する

## `.feature` に記載しない Rule

どの project の要件でもない Rule は、`.feature` に記載せず、計画にだけ記載する。計画の区分は「新規」にする。
例: リポのルートの `CLAUDE.md` の指示、リポの全体で使う CI のワークフロー。

## 配置場所とファイル名

`.feature` は、Rule の対象の project の直下の `features/` に配置する。

| 要件の種類 | ファイル名 |
|:---|:---|
| 個別の機能要件 | `<機能の名前>.feature`。機能の名前の空白は `-` に置き換える |
| 共通の機能要件と非機能要件 | `<project の名前>-<項目の英語の名前>.feature` |

## 項目の一覧

項目は、デジタル庁の標準ガイドライン（DS-100）の第 3 編第 5 章のものを使う。Rule を記載する Feature は、DS-100 の項目の定義を読んで決める。

### 共通の機能要件の項目

| 項目の英語の名前 | 項目 |
|:---|:---|
| `screen` | 画面 |
| `form` | 帳票 |
| `data` | データ |
| `external-interface` | 外部インタフェース |

### 非機能要件の項目

| 項目の英語の名前 | 項目 |
|:---|:---|
| `usability-accessibility` | ユーザビリティ及びアクセシビリティ |
| `system-architecture` | システム方式 |
| `scale` | 規模 |
| `performance` | 性能 |
| `reliability` | 信頼性 |
| `scalability` | 拡張性 |
| `upward-compatibility` | 上位互換性 |
| `neutrality` | 中立性 |
| `continuity` | 継続性 |
| `information-security` | 情報セキュリティ |
| `runtime-environment` | 情報システム稼働環境 |
| `data-management` | データマネジメント |
| `test` | テスト |
| `migration` | 移行 |
| `handover` | 引継ぎ |
| `training` | 教育 |
| `operation` | 運用 |
| `maintenance` | 保守 |
