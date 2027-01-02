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
  - action と pecot-actions のワークフローの `.feature` は、`packages/pecot-actions/features/` に配置する
  - 開発スキルの `.feature` は、`.claude/skills/features/` に配置する
- `Rule:` の文・Scenario の名前・step の構文は、feature-files.md の「Rule とシナリオの書き方」に従う
- MCP サーバのツール・action・pecot-actions のワークフロー・`plugins/*/skills/` のスキルの `.feature` には、`Feature:` の下に説明文を記載する
  - 説明文は、ドキュメントサイトのページの紹介文になる。形は `.claude/rules/pages-site.md` の「ページの紹介文」に従う
  - 説明文の有無と言語は、`docs-site:lint-defs` が確かめる。スキルでは言語を確かめず、`SKILL.md` の `description` と同じ文が無いことを確かめる
- MCP サーバの resource の `.feature` にも、`Feature:` の下に説明文を記載する。承認者が、Rule を読む前に機能の内容を把握するため
  - この説明文は、サイトに表示しない
- ライブラリの関数とクラスの `.feature` には、`Feature:` の下に、関数かクラスの名前の段落と、説明文の段落をこの順に記載する。機能の名前だけでは、コードのどの関数の要件かを特定できないため
  - 名前の段落には、`` `lintText()` `` のように、名前だけを `` ` `` で囲んで記載する。クラスの名前には `()` を記載しない
  - 説明文には、1 文目に関数かクラスの処理、2 文目にその関数かクラスを使用するプログラムと時期を記載する
  - サイトは、2 つの段落を、`Feature:` の名前の見出しの下に表示する
- ほかの `.feature` には、`Feature:` の下に説明文を記載しない。説明文をサイトに表示するため、このリポだけの規則にする
- 1 つのファイルに複数の Scenario を書いてよい。Scenario の名前は、1 つのファイルの中で重ねない。テストレポートが名前で Scenario を区別するため、このリポだけの規則にする
- Scenario か Feature に、テストレベルのタグを 1 つ付与する。CI が実行する Scenario をタグで選択するため、このリポだけの規則にする
  - タグは `@component`・`@component-integration`・`@system`・`@system-integration` のどれか
  - 定義と選び方は feature-files.md の「シナリオのテスト」にある。このリポだけの決まりは `.claude/rules/test-levels.md` にある
- 同時に実行できない `@github` の Scenario には、次のタグを付与する。判定は `tools/scenario-runs/src/domain/parallel-assign.ts` にある
  - `@sandbox-exclusive`: テスト環境の設定・ファイル全体・Issue の一覧を読む Scenario。リポに鍵を登録する Scenario と、main の `pecot-board-sync.yml` の実行を待つ Scenario にも付与する
  - `@sandbox-main-<ワークフロー>`: テスト環境のリポの main に、そのワークフローのファイルをコミットする Scenario。`<ワークフロー>` は、拡張子を除いたファイル名
- step は Given・When・Then の順に書く。Then は 1 つ以上書き、Given と When は省略できる（[Example](https://cucumber.io/docs/gherkin/reference/)）
- `And`・`But`・`*` は、直前の step と同じ種類に数える。同じ種類の step を列挙するときは `*` を使用できる。Scenario の先頭の step には、Given・When・Then のどれかを書く
- step の文には、起点に入力するコマンドの行・依頼の文・JSON を書かず、操作の目的を書く。入力は step 定義に書く。`@eval` の Scenario の入力だけは、「eval」の節で決めたファイルに書く
  - doc string は、メールの本文のように、step の文章が 1 行に収まらないときだけ使用する（[Doc Strings](https://cucumber.io/docs/gherkin/reference/)）
- step が子のエージェントを起動する Scenario には、`@eval` を付与する。`@eval` は `@system` と、`@github` と `@aws` は `@system-integration` と一緒にだけ付与する。step 定義に記載したエージェントの起動は、hook が検出しないので、Scenario の作成者が確認する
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

このリポでは、次のとおりにします。

- 製品は、nx の project にする。Feature は project ごとに 1 セット作成し、`.feature` は Rule の対象の project の `features/` に配置する
  - 共通ルールと非機能要件の Feature も、project ごとに作成する
- Rule が 1 つも無い共通ルールと非機能要件の Feature は作成しない
  - MCP サーバのツール・action・pecot-actions のワークフロー・`plugins/*/skills/` のスキルは、Rule が無くても、説明文だけの `.feature` を作成する
- 非機能要件の Rule は、例で結果を確かめられる振る舞いとして記載する

- ライブラリ（`libs/` の下の project）の処理が決める動作の要件は、ライブラリの `features/` に記載する。ライブラリを同梱したプラグインの `features/` には、プラグインのコードが決める動作だけを記載する

Feature は、次の機能ごとに 1 つ作成します。

- プラグインと pecot-actions: 利用者が使う機能
- ライブラリ（`libs/` の下の project）: ほかのプログラムが呼び出す関数かクラス 1 つ
  - `Feature:` の名前は、MCP のツールの表示名と同じ形にする。処理と対象を、動詞で始まる 4 語以内の英語で記載する。例: `lintText()` は `Lint Japanese text`
  - 複数の関数に適用する要件は、`ライブラリの共通ルール` の Feature に記載する
  - コマンドの Feature は、開発ツールと同じ形にする
- 開発ツール（`tools/` の下の project と `.githooks`）と、開発スキル（`.claude/skills`）: 開発者が使う機能

識別子には、次の表から選択した「適用する範囲」を含めます。`ALL` のほかは、機能の種類です。

| 適用する範囲 | 対象 |
|:---|:---|
| `SKILL` | スキル |
| `MCP` | MCP サーバのツールとリソース、ツールが共有する処理 |
| `ACTION` | GitHub Actions の action |
| `WORKFLOW` | GitHub Actions のワークフロー |
| `HOOK` | Claude Code のフックと、commit と push のときに動作するフック |
| `COMMAND` | 端末で実行するコマンドとスクリプト。例: テストの実行、lint |
| `SCREEN` | 画面 |
| `FUNCTION` | クラウドがイベントで起動する関数 |
| `LIBRARY` | ライブラリの関数とクラス。同じプログラムの中で呼び出すもので、HTTP の API は含まない |
| `ALL` | 製品か project の全体に適用する共通ルールと非機能要件 |

- 表に行を追加するには、ユーザーの明示の同意が要る
- 適用する範囲は、識別子・ファイル名と、テストレポートの「共通」・「機能別」と種類の段にだけ使用する。ドキュメントサイトの見出しには使用しない
- ツールが読み込む設定とコードの要件は、そのツールを使う機能の Feature に記載する
  - 例: ESLint の規則の要件は、lint に記載する

要件の識別子は、次の表の形にします。

| 要件 | 識別子 | 例 |
|:---|:---|:---|
| 1 つの機能の要件 | `<製品>-<適用する範囲>-<機能>-<番号>` | `PW-MCP-ISSUE_CHECK-001`・`TEXT_RULES-LIBRARY-LINT_TEXT-001`・`CI-WORKFLOW-RELEASE-001` |
| 種類ごとの共通ルール | `<製品>-<適用する範囲>-COMMON-<番号>` | `PW-SKILL-COMMON-001`・`GITHOOKS-HOOK-COMMON-001` |
| 製品の全体の共通ルール | `<製品>-ALL-COMMON-<番号>` | `CI-ALL-COMMON-001` |
| 非機能要件 | `<製品>-ALL-<項目>-<番号>` | `PT-ALL-SCALE-001`・`CI-ALL-PERFORMANCE-001` |

- `<製品>` には、プラグインと pecot-actions では次の表の表記を、ライブラリ・開発ツール・開発スキルでは project の名前を使用する

  | 製品 | 表記 |
  |:---|:---|
  | pecot-workflow | `PW` |
  | pecot-visual | `PV` |
  | pecot-tools | `PT` |
  | pecot-coordinator | `PC` |
  | pecot-actions | `PA` |

  - project の名前は、`project.json` の `name` を大文字に変換し、`-` を `_` に置き換えたもの。略称は作成しない
- 機能の名前は、英語の大文字にし、単語の間を `_` でつなぐ。種類と同じ意味の語は含めない
  - MCP サーバのツール・action・ワークフロー・フック・スキルには、その名前を使用する。プラグインのスキルでは、先頭の `w-`・`v-`・`c-` を除く（例: `w-active` は `ACTIVE`）
  - 本文のテンプレートの resource は、`PECOT_TEMPLATE` にする
  - ライブラリの関数とクラスには、コードの名前を使用する。例: `lintText()` は `LINT_TEXT`、`GitHubClient` は `GITHUB_CLIENT`
- 非機能要件の項目は、`requirement-items.md` の英語の名前を使用する
- 1 つの機能の一部だけの Feature と、製品の名前の Feature は作成しない

ファイル名は、番号を除いた要件の識別子を使用します。大文字は小文字に変換し、`_` は `-` に置き換えます。例えば、`PW-MCP-ISSUE_CHECK-001` の `.feature` は、`pw-mcp-issue-check.feature` にします。

`check-features` は、製品の表記・project のディレクトリ・適用する範囲を `.githooks/src/requirement-projects.json` から読み取ります。製品か project を追加する PR では、このファイルも変更します。

開発スキルの `.feature` には、要件だけを記載します。シナリオを実行する project はありません。

## 要件の識別子

`.feature` の Rule は、ドキュメントサイトの要件になります。サイトの要件は、その Rule のシナリオのテストの結果にリンクします。

計画で合意した Rule を `.feature` に追加するときは、`Rule:` の行の直前の行に、要件の識別子を `@<製品>-<適用する範囲>-<機能>-<番号>` の形で 1 つ付与します。

- 製品・適用する範囲・機能の書き方は、「Feature の単位と名前」にある
- 番号は 3 桁以上の数にし、足りない桁は先頭を 0 で埋める。ほかの `.feature` の番号は数えない
  - 今までに付与した最大の番号に 1 を足す。削除した要件の番号は、使用しない
  - 識別子の無い Rule を commit すると、`check-features` が、main の履歴にある番号も確認し、付与する識別子を表示する
- 識別子はリポで一意にする
- Rule は、「Feature の単位と名前」の決まりで選んだ Feature の `.feature` に追加する。ドキュメントサイトで要件を表示するページの決まりは、`.claude/rules/pages-site.md` の「要件の表」の項目にある
- 計画の区分が「変更」の Rule は、`Rule:` の文を書き換え、識別子は変更しない。「廃止」の Rule は、`Rule:` と一緒に識別子も削除する
- 別の `.feature` に移動した Rule と、名前を変更した `.feature` の Rule には、新しいファイル名の識別子を付与し直す
- 識別子は、計画・決定のカード・利用者への報告に記載しない

## シナリオと機能の識別子

テストレポートと eval の実行の記録は、名前を変更したシナリオを識別子で同じシナリオと判定します。

シナリオを追加するときは、シナリオの直前のタグの行に、シナリオの識別子を `@<要件の識別子>-<番号>` の形で 1 つ付与します。

- 番号の桁数と決め方は、要件の識別子と同じにし、要件ごとに数える
  - 識別子の無いシナリオを commit すると、`check-features` が付与する識別子を表示する
- シナリオの名前・step・`Rule:` を変更しても、識別子は変更しない
- 別の Rule に移動したシナリオには、移動先の番号で識別子を付与し直す
- 識別子は、Scenario と Scenario Outline にだけ付与する。Feature・Rule・Examples には付与しない
- 機能の識別子は、番号を除いた要件の識別子にする。`.feature` には記載しない
  - テストレポートには、タグ `@<製品>-<適用する範囲>-<機能>` を表示する。`tools/scenario-runs/src/domain/scenario-identity.ts` が、シナリオの識別子から作成する
- 履歴を照合する 2 つの ID も、同じファイルが計算する
  - `testCaseId` は、シナリオの識別子から計算する。名前を変更したシナリオの履歴を引き継ぐため
  - `historyId` は、シナリオの名前とパラメータから計算する。識別子を付与する前の履歴を引き継ぐため
- 2 つの ID は、`tools/scenario-runs/src/cucumber/allure-reporter.mjs` が結果に設定する。`cucumber.mjs` の `format` に指定する
- シナリオの識別子を変更すると、テストレポートの履歴は途切れる

```gherkin
    @CI-WORKFLOW-RELEASE-001
    Rule: release.yml は、開発者が完全な SHA で指定した main の commit からプラグインをリリースし、リリースのコミットを main に反映する

      @system-integration @CI-WORKFLOW-RELEASE-001-001
      Scenario: main の commit のリリースを開始すると、リリースのコミットが main の先頭になる
```

### 変更前の識別子

Issue #1944 より前にリリースしたタグの `.feature` には、`@req-<ファイル名>-<番号>` と `@scenario-<ファイル名>-<番号>` の識別子があります。リリース版のサイトとテストレポートはこのタグから作成するので、次のファイルは変更前の形も読み取ります。

- `tools/scenario-runs/src/domain/scenario-identity.ts`・`tools/scenario-runs/src/domain/projects.ts`
- `tools/docs-site/src/domain/requirements.ts`・`tools/docs-site/docs/_ext/iface_defs.py`
- `tools/ci/src/test_report/generate.py`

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
  - ci だけは例外にする。`ci:test-features-github` は `@github` の Scenario だけを、`ci:test-features-aws` は `@aws` の Scenario だけを実行する。ほかの Scenario は、`ci:test-features` が実行する
    - Scenario を 3 つの target に分けるのは、fork の PR でも、GitHub と AWS を使用しない Scenario を実行するため
- テスト環境につなぐ target（`test-features-github`・`test-features-aws`）は、`@eval` の無い Scenario をすべて実行する。`test-features` が実行する Scenario は除く
  - `inputs` のファイルか、実行する Scenario が変わったときに実行する
  - PR の CI とマージキューは、`@system-integration` 以外の Scenario を実行する。`@system-integration` の Scenario は、main へのマージの後に `system-integration.yml` が実行する。決まりは `.claude/rules/test-levels.md` の「実行する時期」にある
  - テストレポートを作成する `test-report.yml` は、開発版の引き継ぎに使える結果が無いときと、リリース版で、`system-tests` の job で実行する
  - `.feature` は `inputs` に含めない。`tools/scenario-runs/bin/system-pickles.mjs` が、実行する Scenario を base と head で比べる。`Rule:` の文と、実行しない Scenario だけの変更では実行しない。`.feature` だけを変更した PR では、変更した Scenario だけを実行する
  - 入力が前の実行と同じなら、nx が前の結果を使用し、Scenario を実行し直さない。失敗した実行の結果は、nx が保存しない
  - `PECOT_TEST_FEATURES_CACHE_ONLY=1` を渡すと、Scenario を実行せずに終了コード 75 で終了する。テスト環境を確保する前に、nx が前の結果を使用できるかを確かめるために渡す。CI のワークフローは渡さない
- `test-features` とテスト環境につなぐ target は、結果を [Cucumber Messages](https://github.com/cucumber/messages) でも出力する。出力先は `<project>/test-results/<target>/cucumber-messages/messages.ndjson` にする
  - `test-features` は `project.json` のコマンドの `--format` で、テスト環境につなぐ target は `run-profile.mjs` で出力先を指定する。`cucumber.mjs` には記載しない
  - 新しい target には、`outputs` に `cucumber-messages` のディレクトリも記載する
- テスト環境につなぐ target を持たない project の `test-features` は、`@eval` の無い Scenario をすべて実行する
  - 対象は pecot-visual・text-rules・workflow-core・scenario-runs・githooks・ja-writing・docs-site・living-docs
- `test-features-eval` は、main との分岐点から `skills/<スキル>/` の下が変わったスキルの `@eval` を、1 度だけ実行する
  - main との分岐点の commit に無い記録を持つ Scenario は、このブランチで実行済みとして選ばない
  - 実行し直すのは、利用者が指示したときだけにする（`--rerun`）。全件は `--all` で実行する（モデルを変えたときなど）
  - エージェントの定義や CLAUDE.md だけを変えた PR では、eval を実行しない
- 1 つの Scenario は `<ファイル>:<行>` で選ぶ。nx 経由では `--` の後に置く（`pnpm exec nx run pecot-workflow:test-features-github -- <ファイル>:<行>`）。`--` の前に置くと nx が受け取り、シナリオの実行に渡らない
- `eval-records` は、`@eval` の Scenario の実行の記録を Allure の結果にする。シナリオは実行せず、記録の無い Scenario は skipped になる
  - `@eval` の Scenario が 1 つも無い project では失敗する。その project には、この target と `report-lanes.json` の項目を追加しない
- 実行の記録は、1 回の実行ごとに 1 つのファイルに書く
  - パスは `features/runs/<名前>/<実行の日時>-<commit の先頭 7 桁>-<シナリオの識別子の番号>.json` にする
    - シナリオの識別子の番号には、`001-001` のように、要件の番号も含める
  - `scenario` には、シナリオの識別子を記載する。名前を変更した Scenario の記録も、同じ Scenario の記録として照合する
  - 同じ Scenario の記録のうち、main との分岐点の commit に無いファイルは、次の記録を書くときに削除する
  - リリースの版上げは `scenario-runs prune` を実行し、Scenario ごとに 1 つを残して記録を削除する
