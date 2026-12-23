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
- 1 つのファイルに複数の Scenario を書いてよい。Scenario の名前は、1 つのファイルの中で重ねない
- Scenario か Feature に、テストレベルのタグを 1 つ付ける
  - タグは `@component`・`@component-integration`・`@system`・`@system-integration` のどれか
  - 決め方は `.claude/rules/test-levels.md` にある
- Given・When・Then の step を 1 つ以上ずつ、この順に書く。`And`・`But` は直前の step と同じ種類に数える
- `*` の step と、Scenario の先頭の `And`・`But` は使わない
- When の step に doc string を付け、起点への入力を書く。起点がスキルなら子のセッションへの依頼の文、利用者が打つコマンドならその行を書く。ほかの step の文は起点に入力しない
- 子のエージェントを起動する Scenario には `@eval` を付ける。`@eval` は `@system` と一緒にだけ付ける
- step 定義は Cucumber.js の `Given`・`When`・`Then` で書き、包む層を作らない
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

Feature の単位は、IPA の「機能要件の合意形成ガイド」が対象の種類ごとに定める合意の単位にします。1 つの単位につき 1 つの Feature にします。

| 対象 | ガイドの単位 | Feature の名前 |
|:---|:---|:---|
| スキル・エージェント・ワークフロー | システム振舞い編のシステム化業務 1 つ | スキル・エージェントの名前と、ワークフローのファイル名から拡張子を除いたもの |
| MCP のツール・Action・フック | 外部インタフェース編の外部インタフェース 1 つ | ツール・Action の名前と、`hooks/hooks.json` のイベントの名前（`PreToolUse`・`PostToolUse` など） |
| MCP サーバの複数のツールに共通する振る舞いと、pecot-actions の複数のワークフローに共通する振る舞い | ガイドにある項目 1 つ | 次の表の語 |
| 利用者に配布しない project のコマンド・hook・テストの target | バッチ編のバッチ処理 1 つ | `package.json` の `bin` とそのサブコマンド、`.pre-commit-config.yaml` の `id`、`project.json` の target |
| テストレポート | 帳票編の帳票 1 つ | テストレポート |

共通する振る舞いの Feature の名前は、次の表のとおりにします。MCP サーバの振る舞いの Feature は、MCP の仕様（2025-11-25 版）の節ごとに 1 つ作成します。

| 対象 | 振る舞い | Feature の名前 | ガイドでの記載 |
|:---|:---|:---|:---|
| MCP サーバ | 仕様の Transports の節 | 接続方式 | 外部インタフェース編の一覧の項目「接続方式」 |
| MCP サーバ | 仕様の Error Handling の節 | 例外処理 | 外部インタフェース編「例外処理に関する要件を正しく伝えるには」 |
| MCP サーバ | 仕様の Security Considerations の節 | セキュリティ | 外部インタフェース編「セキュリティポリシ」 |
| MCP サーバ | 仕様の Tool Result の節 | データ形式 | 外部インタフェース編「接続方式、データ形式」 |
| MCP サーバ | 仕様の Lifecycle の節 | ライフサイクル | データモデル編「データのライフサイクル」、概要編「主ライフサイクルプロセス」 |
| MCP サーバ | 仕様の Cancellation の節 | 取消処理 | システム振舞い編の図の「取消処理」 |
| pecot-actions のワークフロー | job を実行する条件 | 処理タイミング | 外部インタフェース編の一覧の項目「処理タイミング」 |
| pecot-actions のワークフロー | 実行に使用する変数と secret | セキュリティ | 外部インタフェース編「セキュリティポリシ」 |

- 表に無い Feature の名前は計画に記載し、利用者の承認の後に作成する
  - 仕様の Listing Tools と Calling Tools の節に対応する語は、ガイドに無い。この 2 つの節の Feature の名前は Feature を作成する Issue の計画に記載する
- 製品の名前の Feature は作成しない
- 1 つのツールやスキルの一部だけの Feature は作成しない。その Rule はそのツールやスキルの Feature に記載する
- 1 つの Feature の Rule を複数の `.feature` に記載するときは、どの `.feature` にも同じ Feature の名前を記載する
- 公開サイトで要件を表示する製品は、`.feature` を配置した場所（`plugins/<名前>/` と `libs/actions/`）で決まる。タグと対応表は追加しない

根拠の文書は次の 4 つです。

- [Gherkin のリファレンスの Feature](https://cucumber.io/docs/gherkin/reference/#feature): Feature は、関連するシナリオをまとめる。「a high-level description of a software feature」
- [Cucumber の文書の Who does what](https://cucumber.io/docs/bdd/who-does-what/): 1 つの Feature にシナリオが多いときは、複数の Feature への分割を推奨する。「you might actually be describing *more* than one feature」
- [MCP の仕様（2025-11-25 版）](https://modelcontextprotocol.io/specification/2025-11-25): MCP サーバの振る舞いの Feature の単位にする節
- [IPA の「機能要件の合意形成ガイド」](https://www.ipa.go.jp/archive/digital/iot-en-ci/jyouryuu/ent03-a.html): 対象の種類ごとの合意の単位と、Feature の名前に使用する語

## 要件の識別子

プラグインと Action の `.feature` の Rule は、公開サイトの要件になります。サイトの要件は、その Rule のシナリオのテストの結果にリンクします。

- 計画で合意した Rule を `.feature` に足すときは、`Rule:` の行の直前の行に、要件の識別子 `@req-<ファイル名>-<番号>` を 1 つ付ける
  - ファイル名は、Rule を足す `.feature` の名前から `.feature` を除いたもの。使える文字は英小文字・数字・`_`・`-` だけ
  - 番号は 3 桁以上の数（足りない桁は先頭を 0 で埋める）で、その `.feature` の中の Rule に付いた識別子の最大の番号に 1 を足した値にする。ほかの `.feature` の番号は数えない
  - 最大の番号は、`Rule:` の行の直前のタグの行だけから求める。doc string と step の文の中の `@req-…` は数えない
- 識別子はリポで一意にする。名前が同じ `.feature` が 2 つあると識別子が重なりうるので、`.feature` の名前はリポで重ねない
- Rule は、「Feature の単位と名前」の決まりで選んだ Feature の `.feature` に足す。公開サイトで要件を表示するページの決まりは、`.claude/rules/pages-site.md` の「機能要件」の項目にある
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
- pecot-visual の `test-features` は、`@eval` の無い Scenario をすべて実行する
- `test-features-eval` は、main との分岐点から `skills/<スキル>/` の下が変わったスキルの `@eval` を、1 度だけ実行する
  - 記録が main との分岐点の記録と違う Scenario は、このブランチで実行済みとして選ばない
  - 実行し直すのは、利用者が指示したときだけにする（`--rerun`）。全件は `--all` で実行する（モデルを変えたときなど）
  - エージェントの定義や CLAUDE.md だけを変えた PR では、eval を実行しない
- 1 つの Scenario は `<ファイル>:<行>` で選ぶ。nx 経由では `--` の後に置く（`pnpm exec nx run pecot-workflow:test-features-github -- <ファイル>:<行>`）。`--` の前に置くと nx が受け取り、シナリオの実行に渡らない
- `eval-records` は、`@eval` の Scenario の実行の記録を Allure の結果にする。シナリオは実行せず、記録の無い Scenario は skipped になる
  - `@eval` の Scenario が 1 つも無い project では失敗する。その project には、この target と `report-lanes.json` の項目を追加しない
- 実行の記録は、`.feature` ごとに 1 つのファイル `features/runs/<名前>.json` に書く
