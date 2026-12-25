---
paths:
  - "**/features/*.feature"
  - "**/features/steps/**/*.ts"
---

# .feature のシナリオ

計画で合意した Rule とそのシナリオは、Gherkin の `.feature` に記述し、Cucumber.js で実行します。
どのシナリオのテストを作成するかは、plan-clarify.md の 2 つの節で決まります。
「変更するものの種類ごとのシナリオとテスト」と「テストレベルごとの決まり」です。
plan-clarify.md は `plugins/pecot-workflow/skills/w-active/references/` にあります。

## 書き方

- project の直下の `features/` に置く。step 定義は `features/steps/` に置く
  - MCP サーバを提供するプラグインも、`cli/` の中ではなく、プラグインの直下に置く（例: `plugins/pecot-workflow/features/`）
  - action と pecot-actions のワークフローの `.feature` は、`libs/actions/features/` に配置する
- `Feature:` の下に説明文を記載しない
- 1 つのファイルに複数の Scenario を書いてよい。Scenario の名前は、1 つのファイルの中で重ねない
- Scenario か Feature に、テストレベルのタグを 1 つ付ける
  - タグは `@component`・`@component-integration`・`@system`・`@system-integration` のどれか
  - 決め方は `.claude/rules/test-levels.md` にある
- Given・When・Then の step を 1 つ以上ずつ、この順に書く。`And`・`But` は直前の step と同じ種類に数える
- `*` の step と、Scenario の先頭の `And`・`But` は使わない
- When の step に doc string を付け、起点への入力を書く。起点がスキルなら子のセッションへの依頼の文、利用者が打つコマンドならその行を書く。ほかの step の文は起点に入力しない
- 子のエージェントを起動する Scenario には `@eval` を付ける。`@eval` は `@system` と一緒にだけ付ける
- step 定義は Cucumber.js の `Given`・`When`・`Then` で書き、包む層を作らない
- step 定義のファイルは、確認する対象の種類（AWS のリソースなど）ごとに 1 つ作成する。Feature ごとには作成しない（[Step Organization](https://github.com/cucumber/docs/blob/main/content/docs/gherkin/step-organization.md)）
  - 例: ログのイベントを確認する step は、ツールが 2 つあっても、`log-events.ts` だけに定義する
  - 複数の種類に共通する step は、共通のファイルに定義する（例: `structured-content.ts`）
- `@eval` の無い Scenario の step 定義は、Then を観測できるいちばん低いテストレベルを実行し、1 回の assert で判定する

```gherkin
@system @eval
Feature: w-quick

  Scenario: 小さな修正を頼むと、Issue と計画のコメントがテスト環境のリポに作成される
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      README の誤字を直す Issue を作って、すぐに着手してください
      """
    Then テスト環境のリポに Issue が 1 件作成され、ボードの進行の欄が Active になる
    And Issue に計画のコメントが投稿される
```

## Feature の単位と名前

Feature は、nx の project ごとに 1 セット作成します。1 セットは、次の 3 種類の要件の Feature です。この 3 種類のほかに、Feature は作成しません。

| 要件の種類 | Feature に記載する Rule | Feature の数 | Feature の名前 |
|:---|:---|:---|:---|
| 個別の機能要件 | 1 つの機能だけの機能要件 | 機能 1 つにつき 1 つ | 機能の名前 |
| 共通の機能要件 | 複数の機能に共通する機能要件 | 項目 1 つにつき 1 つ | 項目の名前 |
| 非機能要件 | 非機能要件 | 項目 1 つにつき 1 つ | 項目の名前 |

`.feature` は、Rule の対象の project の `features/` に配置します。1 つの Feature の Rule は、1 つの `.feature` に記載します。

共通の機能要件と非機能要件の項目は、デジタル庁の標準ガイドライン（DS-100）の第 3 編第 5 章にある項目です。Rule をどの項目の Feature に記載するかは、DS-100 の項目の定義を読んで決定します。

### 個別の機能要件

- 利用者が使う機能 1 つにつき、Feature を 1 つ作成する
  - 例: スキル・エージェント・MCP サーバのツール・GitHub Actions の action とワークフロー・CLI のコマンド
- 1 つの機能の一部だけの Feature は作成しない
- 製品の名前の Feature は作成しない

### 共通の機能要件

- 項目は、次の 4 個にする。4 個のほかに、共通の機能要件の Feature は作成しない
  - 画面・帳票・データ・外部インタフェース
- project に Rule が 1 つも無い項目の Feature は作成しない

### 非機能要件

- 非機能要件の Rule は、例で結果を確かめられる振る舞いとして記載する
- 項目は、次の 18 個にする。18 個のほかに、非機能要件の Feature は作成しない
  - ユーザビリティ及びアクセシビリティ・システム方式・規模・性能・信頼性・拡張性
  - 上位互換性・中立性・継続性・情報セキュリティ・情報システム稼働環境・データマネジメント
  - テスト・移行・引継ぎ・教育・運用・保守
- project に Rule が 1 つも無い項目の Feature は作成しない

### `.feature` のファイル名

- 個別の機能要件の `.feature` は、`<機能の名前>.feature` にする
  - 機能の名前の空白は、`-` に置き換える
- 共通の機能要件と非機能要件の `.feature` は、`<project の名前>-<項目の英語の名前>.feature` にする
  - project の名前は、nx の project の名前にする
  - 項目の英語の名前は、次の表の 22 個にする。表に無い名前は使用しない

| 項目の英語の名前 | 項目 |
|:---|:---|
| `screen` | 画面 |
| `form` | 帳票 |
| `data` | データ |
| `external-interface` | 外部インタフェース |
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

## 要件の識別子

`.feature` の Rule は、公開サイトの要件になります。サイトの要件は、その Rule のシナリオのテストの結果にリンクします。

- 計画で合意した Rule を `.feature` に足すときは、`Rule:` の行の直前の行に、要件の識別子 `@req-<ファイル名>-<番号>` を 1 つ付ける
  - ファイル名は、Rule を足す `.feature` の名前から `.feature` を除いたもの。使える文字は英小文字・数字・`_`・`-` だけ
  - 番号は 3 桁以上の数（足りない桁は先頭を 0 で埋める）で、その `.feature` の中の Rule に付いた識別子の最大の番号に 1 を足した値にする。ほかの `.feature` の番号は数えない
  - 最大の番号は、`Rule:` の行の直前のタグの行だけから求める。doc string と step の文の中の `@req-…` は数えない
- 識別子はリポで一意にする。名前が同じ `.feature` が 2 つあると識別子が重なりうるので、`.feature` の名前はリポで重ねない
- Rule は、「Feature の単位と名前」の決まりで選んだ Feature の `.feature` に足す。公開サイトで要件を表示するページの決まりは、`.claude/rules/pages-site.md` の「要件の表」の項目にある
- 計画の区分が「変更」の Rule は、`Rule:` の文を書き換え、識別子は変更しない。`.feature` の名前を変更したときは、その中の識別子のファイル名も変更する。「廃止」の Rule は、`Rule:` と一緒に識別子も削除する。廃止した番号が、次に足す Rule に付くことはある
- 識別子は、計画・決定のカード・利用者への報告に記載しない

## eval

- `@eval` の Scenario は、スキルごとに 1 本だけ置く。スキルの最も重要な 1 区間を通し、スキルの目的を果たしたかで合否を決める
- eval を足すのは、本番でスキルが目的を果たせなかった振る舞いがあったときだけにする
- 区間より前の決定は、前のやりとり・準備のスクリプト（scaffold）・モックで用意する
- When の依頼の文は、直前の決定のカードの答えか、利用者やワークフローが本番で実際に送る文と同じにする
- 判定は、SKILL.md の文から写したスキルの目的を果たさないと出ない違いを、用意する状態に置いて行う
- 成果物と手順は機械（regex・tool_used・tool_order・file_exists）で判定し、機械で判定できない短い出力にだけ llm の grader を使う
- step 定義は、プラグインを読み込む 1 通りだけで `claude plugin eval` を 3 回実行する。子と llm の grader のモデルは固定し、1 回のコマンドの費用に上限を設ける
- score は、実行ごとの grader の通過の割合の平均にする。この score を `--threshold`（1）と比べて合否を決める
- eval が不合格になったら、trace を読んで原因を確かめ、原因のスキルの文・判定・用意した状態を同じ PR で直す
- eval の結果と原因は PR に書かない。score は実行の記録にだけ残す

## 実行

- テスト環境につなぐ target を持つ project の `test-features` は、`@system` と `@system-integration` の Scenario を実行しない。どちらも、テスト環境につなぐ target が実行する
- テスト環境につなぐ target（`test-features-github`・`test-features-aws`）は、`@eval` の無い Scenario をすべて実行する
  - CI は、`inputs` のファイルか、実行する Scenario が変わった PR とマージキューで実行する
  - テストレポートを作成する `test-report.yml` は、開発版の引き継ぎに使える結果が無いときと、リリース版で、`system-tests` の job で実行する
  - `.feature` は `inputs` に含めない。`libs/scenario-runs/bin/system-pickles.mjs` が、実行する Scenario を base と head で比べる。`Rule:` の文と、実行しない Scenario だけの変更では実行しない。`.feature` だけを変更した PR では、変更した Scenario だけを実行する
  - 入力が前の実行と同じなら、nx が前の結果を使用し、Scenario を実行し直さない。失敗した実行の結果は、nx が保存しない
  - `PECOT_TEST_FEATURES_CACHE_ONLY=1` を渡すと、Scenario を実行せずに終了コード 75 で終了する。CI が、テスト環境を確保する前に、前の結果を使用できるかを確かめるために渡す
- pecot-visual・workflow-core・scenario-runs の `test-features` は、`@eval` の無い Scenario をすべて実行する
- `test-features-eval` は、main との分岐点から `skills/<スキル>/` の下が変わったスキルの `@eval` を、1 度だけ実行する
  - main との分岐点の commit に無い記録を持つ Scenario は、このブランチで実行済みとして選ばない
  - 実行し直すのは、利用者が指示したときだけにする（`--rerun`）。全件は `--all` で実行する（モデルを変えたときなど）
  - エージェントの定義や CLAUDE.md だけを変えた PR では、eval を実行しない
- 1 つの Scenario は `<ファイル>:<行>` で選ぶ。nx 経由では `--` の後に置く（`pnpm exec nx run pecot-workflow:test-features-github -- <ファイル>:<行>`）。`--` の前に置くと nx が受け取り、シナリオの実行に渡らない
- `eval-records` は、`@eval` の Scenario の実行の記録を Allure の結果にする。シナリオは実行せず、記録の無い Scenario は skipped になる
  - `@eval` の Scenario が 1 つも無い project では失敗する。その project には、この target と `report-lanes.json` の項目を追加しない
- 実行の記録は、1 回の実行ごとに 1 つのファイルに書く
  - パスは `features/runs/<名前>/<実行の日時>-<commit の先頭 7 桁>-<Scenario の名前の sha1 の先頭 8 桁>.json` にする
  - 同じ Scenario の記録のうち、main との分岐点の commit に無いファイルは、次の記録を書くときに削除する
  - リリースの版上げは `scenario-runs prune` を実行し、Scenario ごとに 1 つを残して記録を削除する
