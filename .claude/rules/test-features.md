---
paths:
  - "**/features/*.feature"
  - "**/features/steps/**/*.ts"
---

# .feature のシナリオ

計画で合意した Rule とそのシナリオは、Gherkin の `.feature` に記述し、Cucumber.js で実行します。
どのシナリオのテストを作成するかは、`plugins/pecot-workflow/skills/w-active/references/` の 2 つの節で決まります。
feature-files.md の「変更するものの種類ごとのシナリオとテスト」と「テストレベルごとの決まり」です。

## 書き方

- project の直下の `features/` に置く。step 定義は `features/steps/` に置く
  - MCP サーバを提供するプラグインも、`cli/` の中ではなく、プラグインの直下に置く（例: `plugins/pecot-workflow/features/`）
  - action と pecot-actions のワークフローの `.feature` は、`libs/actions/features/` に配置する
  - 開発ツールの `.feature` は、すべて `libs/repo/features/` に配置する。step 定義は、シナリオを実行する project の `features/steps/` に配置する
- `Rule:` の文・Scenario の名前・step の構文は、feature-files.md の「Rule とシナリオの書き方」に従う
- MCP サーバのツール・action・pecot-actions のワークフロー・`plugins/*/skills/` のスキルの `.feature` には、`Feature:` の下に説明文を記載する
  - 説明文は、ドキュメントサイトのページの紹介文になる。形は `.claude/rules/pages-site.md` の「ページの紹介文」に従う
  - 説明文の有無と言語は、`docs-site:lint-defs` が確かめる。スキルでは言語を確かめず、`SKILL.md` の `description` と同じ文が無いことを確かめる
- MCP サーバの resource の `.feature` にも、`Feature:` の下に説明文を記載する。承認者が、Rule を読む前に機能の内容を把握するため
  - この説明文は、サイトに表示しない
- ほかの `.feature` には、`Feature:` の下に説明文を記載しない。説明文をサイトのページの紹介文に使用するため、このリポだけの規則にする
- 1 つのファイルに複数の Scenario を書いてよい。Scenario の名前は、1 つのファイルの中で重ねない。テストレポートが名前で Scenario を区別するため、このリポだけの規則にする
- Scenario か Feature に、テストレベルのタグを 1 つ付与する。CI が実行する Scenario をタグで選択するため、このリポだけの規則にする
  - タグは `@component`・`@component-integration`・`@system`・`@system-integration` のどれか
  - 決め方は `.claude/rules/test-levels.md` にある
- 同時に実行できない `@github` の Scenario には、次のタグを付与する。判定は `libs/scenario-runs/src/domain/parallel-assign.ts` にある
  - `@sandbox-exclusive`: テスト環境の設定やファイル全体を読む、リポに鍵を登録する、または main の `pecot-board-sync.yml` の実行を待つ Scenario
  - `@sandbox-main-<ワークフロー>`: テスト環境のリポの main に、そのワークフローのファイルをコミットする Scenario。`<ワークフロー>` は、拡張子を除いたファイル名
- step は Given・When・Then の順に書く。Then は 1 つ以上書き、Given と When は省略できる（[Example](https://cucumber.io/docs/gherkin/reference/)）
- `And`・`But`・`*` は、直前の step と同じ種類に数える。同じ種類の step を列挙するときは `*` を使用できる。Scenario の先頭の step には、Given・When・Then のどれかを書く
- step の文には、起点に入力するコマンドの行・依頼の文・JSON を書かず、操作の目的を書く。入力は step 定義に書く。`@eval` の Scenario の入力だけは、「eval」の節で決めたファイルに書く
  - doc string は、メールの本文のように、step の文章が 1 行に収まらないときだけ使用する（[Doc Strings](https://cucumber.io/docs/gherkin/reference/)）
- step が子のエージェントを起動する Scenario には、`@eval` を付与する。`@eval` は `@system` と、`@github` は `@system-integration` と一緒にだけ付与する。step 定義に記載したエージェントの起動は、hook が検出しないので、Scenario の作成者が確認する
- step 定義は Cucumber.js の `Given`・`When`・`Then` で書き、包む層を作らない
- step 定義のファイルは、確認する対象の種類（AWS のリソースなど）ごとに 1 つ作成する。Feature ごとには作成しない（[Step Organization](https://github.com/cucumber/docs/blob/main/content/docs/gherkin/step-organization.md)）
  - 例: ログのイベントを確認する step は、ツールが 2 つあっても、`log-events.ts` だけに定義する
  - 複数の種類に共通する step は、共通のファイルに定義する（例: `structured-content.ts`）
- `@eval` の無い Scenario の step 定義は、Then を観測できるいちばん低いテストレベルを実行し、1 回の assert で判定する

```gherkin
@system @eval
Feature: w-ready

  Scenario: README の誤字の修正を依頼すると、Issue と計画のコメントを作成する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が、README の誤字の修正を依頼する
    Then 誤字の修正の Issue が作成される
    And ボードで、Issue の作業が進行中になる
    And Issue に計画のコメントが投稿される
```

## Feature の単位と名前

Feature の単位・ファイル名・Rule を記載する Feature の決め方は、pecot-workflow の w-active のスキルの決まりに従います。決まりは、`plugins/pecot-workflow/skills/w-active/references/` の次の 2 つのページにあります。

- `feature-files.md`: Feature の単位と置き場所、Rule の記載先の決め方、テストレベルの選び方
- `requirement-items.md`: 共通ルールに記載する基準と制約、非機能要件の項目と定義、ファイル名に使う英語の名前

このリポでは、製品を次のとおりに決めます。

- `.githooks`・`.claude/skills` と `libs/` の project は、開発ツールという 1 つの製品にする。`libs/actions`・`libs/text-rules`・`libs/workflow-core` は除く
- ほかの project は、project ごとに 1 つの製品にする。製品の単位は、#1944 でプラグインと pecot-actions に変更する

`check-features` は、製品の `.feature` の配置先を `.githooks/src/requirement-products.json` から読み取ります。プラグインか pecot-actions の project を追加する PR では、このファイルに配置先を追加します。開発ツールの配置先は `libs/repo` だけにし、追加しません。

どの製品でも、次のとおりにします。

- Rule が 1 つも無い共通ルールと非機能要件の Feature は作成しない
  - MCP サーバのツール・action・pecot-actions のワークフロー・`plugins/*/skills/` のスキルは、Rule が無くても、説明文だけの `.feature` を作成する
- 非機能要件の Rule は、例で結果を確かめられる振る舞いとして記載する

### 開発ツールの Feature

Feature は、開発者が使う機能ごとに 1 つ作成します。機能は、次の表の種類に分類します。

| 種類 | 対象 |
|:---|:---|
| `SKILL` | スキル |
| `WORKFLOW` | GitHub Actions のワークフロー |
| `HOOK` | commit と push のときに動作するフック |
| `COMMAND` | 端末で実行するコマンドとスクリプト。例: テストの実行、lint |
| `SCREEN` | 画面 |
| `FUNCTION` | クラウドがイベントで起動する関数 |

- 種類を追加するには、ユーザーの明示の同意が要る
- ツールが読み込む設定とコードの要件は、そのツールを使う機能の Feature に記載する
  - 例: ESLint の規則の要件は lint、リリースのときにバージョンを更新するコードの要件はリリースのワークフローに記載する
- 1 つの機能だけの要件は、性能や情報セキュリティの内容でも、その機能の Feature に記載する
  - w-active のスキルの決まりでは、非機能要件の Feature に記載する。開発ツールでは、この決まりを使用しない
- 種類ごとの共通ルール・全体の共通ルール・全体の非機能要件は、開発ツールの全体で 1 セットにする。lib ごとには作成しない

ファイル名は、番号を除いた要件の識別子を小文字に変換し、`_` を `-` に置き換えた名前を使用します。例外はありません。

`.feature` は、スキルと共通ルールのものも、すべて `libs/repo/features/` に配置します。

| 要件 | 識別子 |
|:---|:---|
| 1 つの機能の要件 | `REPO-<種類>-<機能>-<番号>` |
| 種類ごとの共通ルール | `REPO-<種類>-COMMON-<番号>` |
| 開発ツールの全体の共通ルール | `REPO-ALL-COMMON-<番号>` |
| 開発ツールの全体の非機能要件 | `REPO-ALL-<項目>-<番号>` |

- 例: `REPO-WORKFLOW-DOCS_SITE-001` の `.feature` は、`repo-workflow-docs-site.feature` にする
- 機能の名前は、英語の大文字にし、単語の間を `_` でつなぐ。種類と同じ意味の語は含めない
  - スキルは、スキルの名前をそのまま使用する

シナリオは、要件の対象の処理がある project の `test-features` が実行します。
例えば、`repo-workflow-*.feature` は `ci`、`repo-hook-*.feature` は `githooks` が実行します。

- 実行する `.feature` は、project の次の 2 か所に記載する
  - `features/cucumber.mjs` の `paths`
  - `project.json` の `test-features` の `inputs`
- `scenario-runs:test-lib` は、2 か所の記載の一致を確認する。どの project も実行しないシナリオがあると、失敗する
- このリポだけで使用するスキルの `.feature` には、要件だけを記載する。シナリオを実行する project は無い

### ほかの project の Feature

- Feature は project ごとに 1 セット作成し、`.feature` は Rule の対象の project の `features/` に配置する
- 共通ルールの `.feature` は、`<nx の project の名前>-common-rules.feature` にする。非機能要件の `.feature` は、`<nx の project の名前>-<項目の英語の名前>.feature` にする
- 機能は、スキル・エージェント・MCP サーバのツール・Claude Code のフック・GitHub Actions の action とワークフロー・CLI のコマンドにする
  - 次の project では、表の対象も機能にする

    | project | 機能 |
    |:---|:---|
    | text-rules | `lintText` |
    | workflow-core | 着手の判定・スタックし直し・remote のブランチの操作・手元のブランチの読み取り |
    | pecot-workflow | 本文のテンプレートの resource |
    | pecot-visual | MCP サーバによるスキルの提供 |

  - 機能の `.feature` は、`<機能の名前>.feature` にする。機能の名前の空白と `/` は、`-` に置き換える
  - 機能の名前が日本語のときは、ファイル名を英語の名前にする。本文のテンプレートの resource は `pecot-template.feature` にする
  - 1 つの機能の一部だけの Feature と、製品の名前の Feature は作成しない

## 要件の識別子

`.feature` の Rule は、ドキュメントサイトの要件になります。サイトの要件は、その Rule のシナリオのテストの結果にリンクします。

計画で合意した Rule を `.feature` に追加するときは、`Rule:` の行の直前の行に、要件の識別子を 1 つ付与します。

| 対象 | 形 | 例 |
|:---|:---|:---|
| 開発ツール | `@REPO-<適用する範囲>-<機能>-<番号>` | `@REPO-WORKFLOW-RELEASE-001` |
| ほかの project | `@req-<ファイル名>-<番号>` | `@req-w-active-007` |

- 適用する範囲は、機能の種類にする。開発ツールの全体に適用する共通ルールと非機能要件では、`ALL` にする
- ファイル名は、Rule を追加する `.feature` の名前から `.feature` を除いたもの。文字は英小文字・数字・`_`・`-` だけにする
- 番号は 3 桁以上の数にし、足りない桁は先頭を 0 で埋める。ほかの `.feature` の番号は数えない
  - 開発ツールでは、今までに付与した最大の番号に 1 を足す。削除した要件の番号は、使用しない
    - 識別子の無い Rule を commit すると、`check-features` が、main の履歴にある番号も確認し、付与する識別子を表示する
  - ほかの project では、その `.feature` にある最大の番号に 1 を足す。廃止した番号が、次に追加する Rule に付くことはある
- 識別子はリポで一意にする。名前が同じ `.feature` が 2 つあると識別子が重なりうるので、`.feature` の名前はリポで重ねない
- Rule は、「Feature の単位と名前」の決まりで選んだ Feature の `.feature` に追加する。ドキュメントサイトで要件を表示するページの決まりは、`.claude/rules/pages-site.md` の「要件の表」の項目にある
- 計画の区分が「変更」の Rule は、`Rule:` の文を書き換え、識別子は変更しない。「廃止」の Rule は、`Rule:` と一緒に識別子も削除する
- 別の `.feature` に移動した Rule と、名前を変更した `.feature` の Rule には、新しいファイル名の識別子を付与し直す
  - 開発ツールでは、シナリオを実行する project を変更しても、識別子は変更しない
- 識別子は、計画・決定のカード・利用者への報告に記載しない

## シナリオと機能の識別子

テストレポートと eval の実行の記録は、名前を変更したシナリオを識別子で同じシナリオと判定します。

シナリオを追加するときは、シナリオの直前のタグの行に、シナリオの識別子を 1 つ付与します。

| 対象 | 形 | 例 |
|:---|:---|:---|
| 開発ツール | `<要件の識別子>-<番号>` | `@REPO-WORKFLOW-RELEASE-001-001` |
| ほかの project | `@scenario-<ファイル名>-<番号>` | `@scenario-order-history-003` |

- 番号の桁数と決め方は、要件の識別子と同じにする。開発ツールでは要件ごとに、ほかの project では `.feature` ごとに数える
  - 識別子の無いシナリオを commit すると、`check-features` が付与する識別子を表示する
- シナリオの名前・step・`Rule:` を変更しても、識別子は変更しない
- 開発ツールで別の Rule に移動したシナリオと、別の `.feature` に移動したシナリオには、移動先の番号で識別子を付与し直す
- 識別子は、Scenario と Scenario Outline にだけ付与する。Feature・Rule・Examples には付与しない
- 機能の識別子は、開発ツールでは番号を除いた要件の識別子、ほかの project では `.feature` のファイル名にする。`.feature` には記載しない
  - テストレポートには、タグ `@REPO-<適用する範囲>-<機能>` か `@feature-<ファイル名>` を表示する。`libs/scenario-runs/src/domain/scenario-identity.ts` が、シナリオの識別子から作成する
- 履歴を照合する 2 つの ID も、同じファイルが計算する
  - `testCaseId` は、シナリオの識別子から計算する。名前を変更したシナリオの履歴を引き継ぐため
  - `historyId` は、シナリオの名前とパラメータから計算する。識別子を付与する前の履歴を引き継ぐため
- 2 つの ID を結果に設定するには、`cucumber.mjs` の `format` に `libs/scenario-runs/src/cucumber/allure-reporter.mjs` を指定する
- シナリオの識別子を変更すると、テストレポートの履歴は途切れる
- 開発ツール以外では、削除したシナリオの番号が、次に追加するシナリオに付くことはある。その履歴には、前に同じ番号を付与したシナリオの結果も表示される

```gherkin
    @REPO-WORKFLOW-RELEASE-001
    Rule: release.yml は、開発者が完全な SHA で指定した main の commit からプラグインをリリースし、リリースのコミットを main に反映する

      @system-integration @REPO-WORKFLOW-RELEASE-001-001
      Scenario: main の commit のリリースを開始すると、リリースのコミットが main の先頭になる
```

## eval

- `@eval` の Scenario は、スキルごとに 1 本だけ置く。スキルの最も重要な 1 区間を通し、スキルの目的を果たしたかで合否を決める
- eval を足すのは、本番でスキルが目的を果たせなかった振る舞いがあったときだけにする
- 区間より前の決定は、前のやりとり・準備のスクリプト（scaffold）・モックで用意する
- 依頼の文・前のやりとり・採点の定義は、`features/support/eval/<.feature の名前>/` のファイルに書く
  - `steps.json` に、step の文をキー、同じディレクトリのファイルの名前を値にして書く。step の文を変更したら、キーも同じ文に変更する
  - 依頼の文が無い When か、Scenario の step と一致しない `steps.json` の文か、`steps.json` から参照されないファイルがあると、評価を始めずに失敗する
- 依頼の文は、直前の決定のカードの答えか、利用者やワークフローが本番で実際に送る文と同じにする
- 判定は、SKILL.md の文から写したスキルの目的を果たさないと出ない違いを、用意する状態に置いて行う
- 成果物と手順は機械（regex・tool_used・tool_order・file_exists）で判定し、機械で判定できない短い出力にだけ llm の grader を使う
- step 定義は、プラグインを読み込む 1 通りだけで `claude plugin eval` を 3 回実行する。子と llm の grader のモデルは固定し、1 回のコマンドの費用に上限を設ける
- score は、実行ごとの grader の通過の割合の平均にする。この score を `--threshold`（1）と比べて合否を決める
- eval が不合格になったら、trace を読んで原因を確かめ、原因のスキルの文・判定・用意した状態を同じ PR で直す
- eval の結果と原因は PR に書かない。score は実行の記録にだけ残す

## 実行

- テスト環境につなぐ target を持つ project の `test-features` は、`@system` と `@system-integration` の Scenario を実行しない。どちらも、テスト環境につなぐ target が実行する
  - ci だけは例外にする。`ci:test-features-github` は `@github` の Scenario だけを実行し、ほかの Scenario は `ci:test-features` が実行する。fork の PR でも、GitHub に書き込まない Scenario を実行するため
- テスト環境につなぐ target（`test-features-github`・`test-features-aws`）は、`@eval` の無い Scenario をすべて実行する。`test-features` が実行する Scenario は除く
  - `inputs` のファイルか、実行する Scenario が変わったときに実行する
  - PR の CI とマージキューは、`@system-integration` 以外の Scenario を実行する。`@system-integration` の Scenario は、main へのマージの後に `system-integration.yml` が実行する。決まりは `.claude/rules/test-levels.md` の「実行する時期」にある
  - テストレポートを作成する `test-report.yml` は、開発版の引き継ぎに使える結果が無いときと、リリース版で、`system-tests` の job で実行する
  - `.feature` は `inputs` に含めない。`libs/scenario-runs/bin/system-pickles.mjs` が、実行する Scenario を base と head で比べる。`Rule:` の文と、実行しない Scenario だけの変更では実行しない。`.feature` だけを変更した PR では、変更した Scenario だけを実行する
  - 入力が前の実行と同じなら、nx が前の結果を使用し、Scenario を実行し直さない。失敗した実行の結果は、nx が保存しない
  - `PECOT_TEST_FEATURES_CACHE_ONLY=1` を渡すと、Scenario を実行せずに終了コード 75 で終了する。テスト環境を確保する前に、nx が前の結果を使用できるかを確かめるために渡す。CI のワークフローは渡さない
- `test-features` とテスト環境につなぐ target は、結果を [Cucumber Messages](https://github.com/cucumber/messages) でも出力する。出力先は `<project>/test-results/<target>/cucumber-messages/messages.ndjson` にする
  - `test-features` は `project.json` のコマンドの `--format` で、テスト環境につなぐ target は `run-profile.mjs` で出力先を指定する。`cucumber.mjs` には記載しない
  - 新しい target には、`outputs` に `cucumber-messages` のディレクトリも記載する
- pecot-visual・workflow-core・scenario-runs・githooks の `test-features` は、`@eval` の無い Scenario をすべて実行する
  - text-rules・ja-writing・docs-site・living-docs・nx-release の `test-features` も同じにする
- `test-features-eval` は、main との分岐点から `skills/<スキル>/` の下が変わったスキルの `@eval` を、1 度だけ実行する
  - main との分岐点の commit に無い記録を持つ Scenario は、このブランチで実行済みとして選ばない
  - 実行し直すのは、利用者が指示したときだけにする（`--rerun`）。全件は `--all` で実行する（モデルを変えたときなど）
  - エージェントの定義や CLAUDE.md だけを変えた PR では、eval を実行しない
- 1 つの Scenario は `<ファイル>:<行>` で選ぶ。nx 経由では `--` の後に置く（`pnpm exec nx run pecot-workflow:test-features-github -- <ファイル>:<行>`）。`--` の前に置くと nx が受け取り、シナリオの実行に渡らない
- `eval-records` は、`@eval` の Scenario の実行の記録を Allure の結果にする。シナリオは実行せず、記録の無い Scenario は skipped になる
  - `@eval` の Scenario が 1 つも無い project では失敗する。その project には、この target と `report-lanes.json` の項目を追加しない
- 実行の記録は、1 回の実行ごとに 1 つのファイルに書く
  - パスは `features/runs/<名前>/<実行の日時>-<commit の先頭 7 桁>-<シナリオの識別子の番号>.json` にする
    - 開発ツールの番号は、`001-001` のように、要件の番号も含める
  - `scenario` には、シナリオの識別子を記載する。名前を変更した Scenario の記録も、同じ Scenario の記録として照合する
  - 同じ Scenario の記録のうち、main との分岐点の commit に無いファイルは、次の記録を書くときに削除する
  - リリースの版上げは `scenario-runs prune` を実行し、Scenario ごとに 1 つを残して記録を削除する
