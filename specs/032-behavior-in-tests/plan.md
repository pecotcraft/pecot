# Implementation Plan: 振る舞いをテストだけで記述し、利用者と合意したシナリオを記述したテストから実装する

**Branch**: `claude/project-thread-xrl14u/1079` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/032-behavior-in-tests/spec.md`

## Summary

この Epic は次の 5 つの塊で進める。調査の結果と判断の理由は [research.md](research.md) に記載した。

1. **シナリオの書式**: テストの範囲で書式を分ける。CUJ のテストは Gherkin の `.feature` に記述し、ほかのテストは題を今の規約のまま 1 文で書き、本体を `Given:`・`When:`・`Then:` の 3 つの Allure の step に分ける。
   補助を `libs/interface-spec` と pytest・bats の共通の場所に追加し、commit の前の検証で書式の抜けを検出する（R1〜R3）
2. **既存のテストの書き直し**: vitest 約 8,000 件・pytest 約 1,200 件・bats 約 320 件を、振る舞いを変えずにシナリオの書式に書き直す。project ごとに、書き直しの前と後のテストの題と合否が同じことを確かめる
3. **発見とテストファーストの手順**: w-active と w-quick に、計画の前にシナリオの案を提示して合意を得る Step と、テストを最初に commit する Step を追加する。計画と PR のテンプレートを変更し、憲章の原則 III をテストから始める順序に改め、原則 IX の CUJ の決まりをシナリオごとのテストの選び方に合わせる。
   利用者に配布するのはこの塊だけにする（R9）
4. **CUJ のテストと eval**: CUJ を各プラグインの `tests/cuj/` に `.feature` として記述し、Cucumber.js のステップ定義から子の `claude -p` を起動して実行する。eval は `claude plugin eval` の形式で `tests/evals/` に記述する。
   どちらも CI のレーンにせず、nx の `test-cuj`・`test-eval` で実行する（R4〜R6）
5. **実行の記録とリリース**: 実行の記録をリポに commit し、読み込まれたファイルの blob の SHA で再実行するシナリオを選ぶ。CUJ のテストと eval の記録を、リリース版のテストレポートに自動テストと並べて表示する。手動テストは設けず、今目視で確認している項目は自動テストか eval に置き換える（R7・R8・FR-031）

## Technical Context

**Language/Version**: TypeScript（vitest の補助・ESLint の規則・`libs/scenario-runs`）、Python（pytest の補助・commit の前の検査・テストレポートの作成）、Bash（bats の補助と formatter）、Markdown（スキル・テンプレート・eval のケース）、JSON（実行の記録）

**Primary Dependencies**: Cucumber.js（`@cucumber/cucumber`）と `allure-cucumberjs`（CUJ のテスト。新しく追加する）、`@cucumber/gherkin`（`.feature` の検査）、vitest と `allure-vitest`・`allure-js-commons`（今の版）、
`allure-pytest`、bats と今の Allure の formatter（`.githooks/scripts/test_report/bats/allure-formatter.sh`）、ESLint（今の `test-title` の規則と同じ置き場所）、
Claude Code の CLI（`claude -p --plugin-dir --output-format stream-json`・`claude plugin eval`）、git（blob の SHA）、Allure Report（今のテストレポート）。`allure-cucumberjs` の版は `allure-js-commons` と揃える

**Storage**: リポに commit するファイルだけを使う。CUJ のテストと eval の実行の記録は `tests/cuj/runs/`・`tests/evals/runs/` に JSON で保存する（[data-model.md](data-model.md)）

**Testing**: vitest・pytest・bats の今のレーン。書き直しは前と後の JUnit の結果（題と合否）を比較して確かめる。CUJ のテストと eval は、新しいターゲット `test-cuj`・`test-eval` で実行し、外へ書き込む CUJ は `pecotcraft/pecot-sandbox` とボード「pecot sandbox」に書き込む

**Target Platform**: クラウドのスレッドと開発者の端末（Linux、Node 24）での実行。リリースの dry-run とテストレポートの作成は GitHub Actions

**Project Type**: 新しい nx project 1 つ（`libs/scenario-runs`）。`libs/interface-spec`・`.githooks`・各 project のテスト・pecot-workflow の配布物を変更する

**Performance Goals**: SC-006（リリースの前の再実行が、全数の実行より短い）。CUJ のテストは 1 本に数分を要する前提で、選択によって実行の本数を減らす

**Constraints**: 書き直しで振る舞いを変えない（FR-005）。CUJ のテストの起点には When の doc string だけを入力する（FR-018）。外への書き込みは検証用のリポとボードだけ（FR-019）。eval は `claude plugin eval` の形式に従う（FR-026）。配布物の変更は発見とテストファーストの手順だけ（FR-034）。
`test-cuj`・`test-eval` は CI のレーンと `test` の全量実行の起点に含めない。ルート直下のディレクトリを増やさない

**Scale/Scope**: シナリオの書式に書き直すテストは、
vitest が約 8,076 件（pecot-visual 3,033・workflow-core 1,835・pecot-workflow 1,740・pecot-tools 437・actions 313・interface-spec 277・text-rules 214・`.nx` 71・ja-writing 67・pecot-coordinator 32）、
pytest が約 1,217 件（`.githooks` 1,166・interface-spec 51）、bats が約 321 件（pecot-visual 241・pecot-workflow 30・pecot-tools 30・`.githooks` 20）。eval は pecot-workflow のスキルの 3 つ以上（SC-005）

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原則 | 判断 | 理由 |
|---|---|---|
| I. ライブラリ優先 | 合格 | CUJ のテストの実行の補助・実行の記録・再実行の選択・記録の Allure の結果への変換を `libs/scenario-runs` にまとめる。Given/When/Then の補助と lint の規則は、今のテストの補助がある `libs/interface-spec` に追加する（R10） |
| II. テキストのインタフェース | 合格 | `libs/scenario-runs` は機能をライブラリ自身のコマンドラインで公開し、結果を JSON で標準出力に返す（[contracts/scenario-runs-cli.md](contracts/scenario-runs-cli.md)） |
| III. テストファースト | 合格 | この Epic で原則 III を、合意したシナリオを記述したテストを先に記述し、失敗を確かめてから実装する順序に改める（FR-011）。利用者の承認は、計画の承認でなくシナリオの合意のカードで行う。原則の再定義なので、憲章の版は MAJOR の 6.0.0 に上げる |
| IV. 標準準拠 | 合格 | CUJ のテストは、Gherkin を Cucumber の公式の実装（Cucumber.js）で実行し、Allure の公式の連携（`allure-cucumberjs`）で表示する。ほかのテストの Given/When/Then の目印は Allure に置き場所が無いので、step の名前に付ける独自の決まりにし、research の R1 に記載した。テストレポートの表示は Allure の step と結果のファイルの形式、eval は `claude plugin eval` の形式（`prompt.md` と `graders/`）、子のセッションの観測は Claude Code の `stream-json` の出力に従う。公式の手段に置き場所の無い、読み込まれたファイルの記録だけを独自に作成する |
| V. 品質の自動チェック | 合格 | `libs/scenario-runs` を lint・test・knip の対象に追加する。シナリオの書式の抜けは、ESLint の規則と commit の前の hook で検出し、commit を中止させる |
| VI. 層の分離 | 合格 | `libs/scenario-runs` の domain（選択・記録の組み立て・Allure の結果への変換）は I/O を含まない。git・ファイル・子の `claude` の起動は infra に配置する |
| VII. シンプルさ | 合格 | 新しい nx project は `libs/scenario-runs` の 1 つ |
| VIII. 抽象化しない | 合格 | Allure の step と Cucumber.js のステップ定義をそのまま使う。`givenStep`・`whenStep`・`thenStep` の補助は、step の名前の先頭に目印を付与するだけで、step の動作を変えない（R3） |
| IX. モックより実物でテストする | 合格（改正を含む） | CUJ のテストは、作業ツリーのプラグインの写しを実際の `claude` に読み込ませて実行し、外への書き込みは検証用のリポに流す。今の IX は、変更を毎回計画の CUJ で確かめることを求める。CUJ のテストを毎回は求めない新しい選び方（data-model の「シナリオごとのテストの選び方」）に合わせて、T016 で IX も改める |

Phase 1 の後の再確認（2026-12-07）: 合格。ルート直下のディレクトリは増えない。原則 III と IX の改正はこの Epic の最初の塊の PR に含める。

## Project Structure

### Documentation (this feature)

```text
specs/032-behavior-in-tests/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── scenario-format.md             # テストの書式・補助・検査
│   ├── scenario-runs-cli.md           # libs/scenario-runs のコマンドと nx のターゲット
│   └── distributed-templates.md       # 配布する計画と PR のテンプレートの変更
└── tasks.md                           # /speckit-tasks
```

### Source Code (repository root)

```text
libs/interface-spec/
├── src/vitest/step.ts                 # givenStep・whenStep・thenStep と同期の版を追加する
└── src/eslint/scenario-steps.ts       # 新しい ESLint の規則。各 project の eslint.config.js が読み込む

libs/scenario-runs/                    # 新しい nx project。配布しない
├── src/domain/                        # 記録の組み立て・再実行の選択・Allure の結果への変換
├── src/infra/                         # git の blob の SHA・stream-json の読み取り・子の claude の起動
├── src/cli.ts                         # list・select・record・allure の各コマンド
├── src/cucumber/                      # CUJ のテストの共通のステップ定義と、プラグインの写し・子のセッションの起動
├── tests/
└── project.json・package.json

.githooks/
├── pre-commit/check-pytest-scenarios.py   # pytest のシナリオの書式の検査
├── pre-commit/check-bats-scenarios.py     # bats のシナリオの書式の検査
├── pre-commit/check-cuj-features.mjs      # CUJ のテストの .feature の書式の検査
├── scripts/test_report/pytest/scenario.py # pytest の given_step・when_step・then_step。run.sh の PYTHONPATH と docs の pyproject.toml が置き場を加える
├── scripts/test_report/bats/              # pecot-bats に given_step などを追加し、formatter が step の目印を読む
├── scripts/test_report/                   # リリース版の作成で、CUJ のテストと eval の記録を Allure の結果に加える
└── lib/nx-lanes.sh・ci/list-test-lanes.sh  # test-cuj・test-eval をレーンの対象から外す

plugins/<pecot-workflow|pecot-visual|pecot-tools>/cli/tests/
├── cuj/                               # CUJ のテスト（*.feature）・ステップ定義（steps/）・Cucumber.js の設定（cucumber.mjs）と runs/
└── evals/                             # eval のケース（<ケース>/prompt.md・graders/）と runs/
plugins/pecot-coordinator/tests/{cuj,evals}/   # 同じ形

plugins/pecot-workflow/                # 配布物の変更（FR-034）
├── skills/w-active/SKILL.md           # 発見の Step と、テストを最初に commit する Step
├── skills/w-quick/SKILL.md            # 同じ
├── skills/w-help/references/plan-clarify.md・cuj-run.md
├── cli/templates/comment/plan.md      # シナリオから始まる形に変更する（Scenarios・Verification）
└── cli/templates/pr/create.md         # Verified にテストの失敗とパスの記録の欄を追加する

.specify/memory/constitution.md        # 原則 III を改める（6.0.0）
.claude/rules/test-conventions.md      # シナリオの書式の決まりを追加する
.github/workflows/release.yml          # dry-run で、再実行する CUJ のテストと eval を表示する
各 project の tests                    # 既存のテストをシナリオの書式に書き直す
```

**Structure Decision**: シナリオの書式の補助と lint は、今のテストの補助がある `libs/interface-spec` に追加する。CUJ のテスト・eval とそれぞれの記録は、各プラグインの tests の下に置く。実行の記録・選択・変換の処理は新しい `libs/scenario-runs` にまとめる。

## フェーズの見通し

tasks.md で決める。前提の形だけを先に記載する。

| フェーズ | 中身 | 前提条件 |
|---|---|---|
| 1 | シナリオの書式の補助と検査: 補助（vitest・pytest・bats）、ESLint の規則と hook、`test-conventions.md`、憲章の原則 III（US1・FR-001〜FR-004・FR-011） | なし |
| 2〜7 | 既存のテストの書き直し。project ごとにフェーズを分け、テストを書き直した project から書式の検査を有効にする（FR-005） | 1 |
| 8 | 発見とテストファーストの手順: w-active・w-quick・計画と PR のテンプレート・`plan-clarify.md`・`cuj-run.md`（US2・US3・FR-006〜FR-015・FR-034） | 1 |
| 9 | `libs/scenario-runs` と `test-cuj`: Cucumber.js の導入、CUJ のテストの共通のステップ定義と `.feature` の検査、実行の記録・再実行の選択（US4・US6 の共通の部分・FR-016〜FR-018・FR-027〜FR-029） | 1 |
| 10 | CUJ のテストへの書き直し: 計画のコメントにある有効な CUJ を移し、一覧を取得できるようにする（FR-019〜FR-021） | 9 |
| 11 | eval と `test-eval`: pecot-workflow のスキルの 3 つ以上（US5・FR-022〜FR-026・FR-030） | 9 |
| 12 | リリース: dry-run の再実行の対象の表示、リリース版のテストレポートへの記録の表示、目視の確認の自動テストか eval への置き換え（US6・FR-025・FR-028・FR-030・FR-031） | 9 |

## Complexity Tracking

該当なし。
