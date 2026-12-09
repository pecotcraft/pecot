# Tasks: 振る舞いをテストだけで記述し、利用者と合意したシナリオを記述したテストから実装する

**Input**: `specs/032-behavior-in-tests/` の設計の文書

**Prerequisites**: [plan.md](plan.md)・[spec.md](spec.md)・[research.md](research.md)・[data-model.md](data-model.md)・[contracts/](contracts/)・[quickstart.md](quickstart.md)

**Tests**: 憲章の原則 III に従い、実装のタスクの前にテストのタスクを配置する。テストは失敗を確かめてから実装する。Phase 1 で原則 III を改めた後のフェーズでは、テストを [contracts/scenario-format.md](contracts/scenario-format.md) の書式で記述する。

**CUJ**: Issue・PR・ボードに書き込む確認は `pecotcraft/pecot-sandbox` とボード「pecot sandbox」だけに流す。書き込む前に `sandbox-check` スキルを読む。

**Organization**: フェーズは plan の「フェーズの見通し」の 12 個に合わせる。1 フェーズが 1 つの Issue になる。既存のテストの書き直し（Phase 2〜7）は、project の単位で分ける。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: ほかのファイルを変更し、終わっていないタスクに依存しないので、並行して進められる
- **[Story]**: spec のユーザーストーリー（US1〜US6）

## Path Conventions

- 新しい nx project: `libs/scenario-runs/`
- プラグインの tests: pecot-workflow・pecot-visual・pecot-tools は `plugins/<名前>/cli/tests/`、pecot-coordinator は `plugins/pecot-coordinator/tests/`
- 作業ファイル: `.pecot/work/<Issue番号>/`

---

## Phase 1: シナリオの書式の補助と検査を作る（US1, P1）

**Goal**: 3 つのテストの道具で、Given・When・Then の step を記述する補助と、書式の抜けを検出する検査を用意し、規約と憲章を改める（FR-001〜FR-004・FR-011）

**Independent Test**: [quickstart.md](quickstart.md) の「1. シナリオの書式」の 3 つの確認がすべて期待どおりになる

### テスト

- [x] T001 [P] [US1] `givenStep`・`whenStep`・`thenStep` と同期の版が、名前の先頭に `Given:`・`When:`・`Then:` と空白 1 つを付与した step を作成すること、reporter の無い所で本体だけを呼び出すことのテストを `libs/interface-spec/tests/step.test.ts` に追加する
- [x] T002 [P] [US1] ESLint の規則 `test-scenario/steps` の RuleTester のテストを `libs/interface-spec/tests/eslint-scenario-steps.test.ts` に作成する。
      3 種類がそろったテスト・1 種類が欠けたテスト・順序の違うテスト・Then の後に When を再び配置したテスト・同じファイルの補助の関数を呼び出す表のテスト・補助の関数を同じファイルで読めないテストのケースを含める
- [x] T003 [P] [US1] pytest の `given_step`・`when_step`・`then_step` が、目印を付与した `allure.step` を作成するテストを `.githooks/tests/test_report_pytest_scenario.py` に作成する
- [x] T004 [P] [US1] bats の `given_step`・`when_step`・`then_step` の出力を formatter が step に変換し、失敗したテストでは最後に開始した step を失敗にするテストを `.githooks/tests/test_bats_report.py` に追加する
- [x] T005 [P] [US1] `check-pytest-scenarios.py` のテストを `.githooks/tests/test_check_pytest_scenarios.py` に作成する。ケースは T002 と同じ観点にする
- [x] T006 [P] [US1] `check-bats-scenarios.py` のテストを `.githooks/tests/test_check_bats_scenarios.py` に作成する。ケースは T002 と同じ観点にする
- [x] T007 [P] [US1] Allure の quality gate に、Given・When・Then の 3 種類の step が無い passed のテストを検出する規則を追加したときのテストを、今の `step-gate.mjs` のテストと同じ場所に追加する。検査を有効にした project の結果だけを対象にするケースを含める

### 実装

- [x] T008 [US1] `libs/interface-spec/src/vitest/step.ts` に `givenStep`・`whenStep`・`thenStep`・`givenStepSync`・`whenStepSync`・`thenStepSync` を追加する。
      `then` の名前は使わない（ES のモジュールの `then` の export が import の結果を thenable にするため）
- [x] T009 [US1] `libs/interface-spec/src/eslint/scenario-steps.ts` に規則 `test-scenario/steps` を作成し、`table-key.ts` と同じ形で config を export する
- [x] T010 [P] [US1] `.githooks/scripts/test_report/pytest/scenario.py` に `given_step`・`when_step`・`then_step` を作成し、
      `.githooks/tests/run.sh` の `PYTHONPATH` と `libs/interface-spec/docs/pyproject.toml` の pytest の `pythonpath` に置き場を加える
- [x] T011 [P] [US1] `.githooks/scripts/test_report/bats/pecot-bats/load.bash` に `given_step`・`when_step`・`then_step` を追加し、
      `.githooks/scripts/test_report/bats/allure-formatter.sh` の `bats_tap_stream_comment` で `pecot-step:` で始まる行を step に変換する
- [x] T012 [P] [US1] `.githooks/pre-commit/check-pytest-scenarios.py` と `.githooks/pre-commit/check-bats-scenarios.py` を、`check-pytest-titles.py`・`check-bats-explains.py` と同じ形で作成する。
      対象の project はファイルの先頭の一覧で決め、Phase 1 では空にする
- [x] T013 [US1] `.pre-commit-config.yaml` に `check-pytest-scenarios` と `check-bats-scenarios` を、`check-pytest-titles`・`check-bats-explains` の隣に追加する
- [x] T014 [US1] `.githooks/scripts/test_report/step-gate.mjs` に、Given・When・Then の 3 種類の step が無い passed のテストを検出する規則を追加する。対象の project は T012 と同じく一覧で決め、Phase 1 では空にする
- [x] T015 [US1] `.claude/rules/test-conventions.md` に「テストの分け方」の節と「シナリオの書式」の節を追加する。
      「テストの分け方」は [data-model.md](data-model.md) の同じ節（合否を決めるもので分ける自動テスト・eval と、今の「テストの層」の節の unit・integration・e2e）を、出典と一緒に写し、手動テストを設けないこと（FR-031）を記載する。
      step の名前の形式・順序・入れ子の step・補助の一覧・検査の一覧を [contracts/scenario-format.md](contracts/scenario-format.md) から写し、research の R1 のとおり step の目印はこのリポ独自の決まりであることと、
      CUJ のテストは Gherkin で記述すること（書式の節は Phase 9 で追加する）を記載する
- [x] T016 [US1] `.specify/memory/constitution.md` の原則 III を、合意したシナリオを記述したテストを先に記述し、失敗を確かめてから実装する順序に改める。利用者の承認はシナリオの合意で行う。
      原則 IX の「変更は、計画の CUJ で実際のスキル・MCP ツール・コマンドを動かして確かめる」を、[data-model.md](data-model.md) の「シナリオごとのテストの選び方」で選んだテストで確かめる決まりに改める。版を 6.0.0 にし、先頭の Sync Impact Report を書き直す。
      `.specify/templates/` と `CLAUDE.md` の更新の要否も Sync Impact Report に記載する
- [x] T017 [US1] [quickstart.md](quickstart.md) の「1. シナリオの書式」の確認を手元で実行し、結果を PR の Verified に記載する

---

## Phase 2: libs/workflow-core のテストをシナリオの書式に書き直す（US1, P1）

**Goal**: workflow-core の vitest 約 1,835 件を、振る舞いを変えずに書き直す（FR-005）

**Independent Test**: [quickstart.md](quickstart.md) の「2. 既存のテストの書き直し」で、書き直しの前と後の JUnit の結果（テストの数・題・合否）が一致し、検査を有効にした lint が通る

- [x] T018 [US1] `libs/workflow-core` の `test-unit` を実行し、書き直しの前の JUnit の結果を `.pecot/work/<Issue番号>/before/` に保存する
- [x] T019 [US1] `libs/workflow-core/src/` と `libs/workflow-core/tests/` のテストを、ディレクトリごとに書き直す。題と `explains` は変えない
- [x] T020 [US1] `libs/workflow-core/eslint.config.js` で `test-scenario/steps` を有効にし、`step-gate.mjs` の対象の一覧に workflow-core を追加する
- [x] T021 [US1] 書き直しの後の JUnit の結果を前と比較し、差が 0 件であることとカバレッジの値を PR の Verified に記載する

---

## Phase 3: pecot-workflow のテストをシナリオの書式に書き直す（US1, P1）

**Goal**: pecot-workflow の vitest 約 1,740 件と bats 約 30 件を、振る舞いを変えずに書き直す（FR-005）

**Independent Test**: Phase 2 と同じ比較で、pecot-workflow のすべてのレーンの差が 0 件になる

- [x] T022 [US1] pecot-workflow のすべてのテストのレーンを実行し、書き直しの前の JUnit の結果を保存する
- [x] T023 [P] [US1] `plugins/pecot-workflow/cli/tests/hooks/` のテストを書き直す
- [x] T024 [P] [US1] `plugins/pecot-workflow/cli/tests/` のうち `hooks/` 以外のテストを書き直す
- [x] T025 [P] [US1] `plugins/pecot-workflow/cli/src/` の下のテストを書き直す
- [x] T026 [P] [US1] pecot-workflow の bats のテストを書き直す
- [x] T027 [US1] `plugins/pecot-workflow/cli/eslint.config.js` で `test-scenario/steps` を有効にし、`check-bats-scenarios.py` と `step-gate.mjs` の対象の一覧に pecot-workflow を追加する
- [x] T028 [US1] 書き直しの後の JUnit の結果を前と比較し、差が 0 件であることとカバレッジの値を PR の Verified に記載する

---

## Phase 4: pecot-visual の vitest をシナリオの書式に書き直す（US1, P1）

**Goal**: pecot-visual の vitest 約 3,033 件を、振る舞いを変えずに書き直す（FR-005）

**Independent Test**: Phase 2 と同じ比較で、pecot-visual の vitest のレーンの差が 0 件になる

- [x] T029 [US1] pecot-visual の vitest のレーンを実行し、書き直しの前の JUnit の結果を保存する
- [x] T030 [P] [US1] `plugins/pecot-visual/cli/src/` の下のテストを書き直す
- [x] T031 [P] [US1] `plugins/pecot-visual/cli/tests/unit/` のテストを書き直す
- [x] T032 [P] [US1] `plugins/pecot-visual/cli/tests/` のうち `unit/` 以外のテストを書き直す
- [x] T033 [P] [US1] `plugins/pecot-visual/assets/slidev/scripts/` のテストを書き直す
- [x] T034 [US1] `plugins/pecot-visual/cli/eslint.config.js` と `plugins/pecot-visual/assets/slidev/eslint.config.js` で `test-scenario/steps` を有効にし、`step-gate.mjs` の対象の一覧に pecot-visual を追加する。
      今は `test-title` の規則を読み込んでいないので、`plugins/pecot-workflow/cli/eslint.config.js` と同じ形で読み込む
- [x] T035 [US1] 書き直しの後の JUnit の結果を前と比較し、差が 0 件であることとカバレッジの値を PR の Verified に記載する

---

## Phase 5: pecot-visual の bats と、pecot-tools・pecot-coordinator のテストを書き直す（US1, P1）

**Goal**: pecot-visual の bats 約 241 件、pecot-tools の vitest 約 437 件と bats 約 30 件、pecot-coordinator の vitest 約 32 件を、振る舞いを変えずに書き直す（FR-005）

**Independent Test**: Phase 2 と同じ比較で、3 つの project の対象のレーンの差が 0 件になる

- [x] T036 [US1] 3 つの project の対象のレーンを実行し、書き直しの前の Allure の結果を保存する
- [x] T037 [P] [US1] pecot-visual の bats のテストを書き直す
- [x] T038 [P] [US1] `plugins/pecot-tools/cli/` の vitest と bats のテストを書き直す
- [x] T039 [P] [US1] `plugins/pecot-coordinator/tests/` のテストを書き直す
- [x] T040 [US1] `plugins/pecot-tools/cli/eslint.config.js` と `plugins/pecot-coordinator/eslint.config.js` で `test-scenario/steps` を有効にし、
      `check-bats-scenarios.py` の対象の一覧に pecot-visual と pecot-tools を、`step-gate.mjs` の対象の一覧に pecot-tools と pecot-coordinator を追加する。
      pecot-visual の bats のレーンは `step-gate.sh` を呼び出さないので、`step-gate.mjs` の pecot-visual は T034 で追加する
- [x] T041 [US1] 書き直しの後の Allure の結果を前と比較し、差が 0 件であることとカバレッジの値を PR の Verified に記載する

---

## Phase 6: libs と actions と .nx のテストを書き直す（US1, P1）

**Goal**: text-rules 約 214 件・ja-writing 約 67 件・interface-spec の vitest 約 277 件と pytest 約 51 件・actions 約 313 件・`.nx/nx-release` 約 71 件を、振る舞いを変えずに書き直す（FR-005）

**Independent Test**: Phase 2 と同じ比較で、対象のすべてのレーンの差が 0 件になる

- [x] T042 [US1] 対象のレーンを実行し、書き直しの前の JUnit の結果を保存する
- [x] T043 [P] [US1] `libs/text-rules` と `libs/ja-writing` のテストを書き直す
- [x] T044 [P] [US1] `libs/interface-spec/tests/` の vitest と `libs/interface-spec/docs/tests/` の pytest を書き直す。Phase 1 で追加した補助のテストも書式に合わせる
- [x] T045 [P] [US1] `actions/` のテストを書き直す
- [x] T046 [P] [US1] `.nx/nx-release/tests/` のテストを書き直す
- [x] T047 [US1] 各 project の `eslint.config.js`（`.nx/nx-release/eslint.config.mjs` を含む）で `test-scenario/steps` を有効にし、`check-pytest-scenarios.py` と `step-gate.mjs` の対象の一覧に追加する
- [x] T048 [US1] 書き直しの後の JUnit の結果を前と比較し、差が 0 件であることとカバレッジの値を PR の Verified に記載する

---

## Phase 7: .githooks のテストを書き直す（US1, P1）

**Goal**: `.githooks` の pytest 約 1,166 件と bats 約 20 件を、振る舞いを変えずに書き直す（FR-005）

**Independent Test**: Phase 2 と同じ比較で、githooks のすべてのレーンの差が 0 件になる

- [x] T049 [US1] githooks のすべてのレーンを実行し、書き直しの前の JUnit の結果を保存する
- [x] T050 [P] [US1] `.githooks/tests/` の pytest を、ファイルの名前の先頭の区分（`test_report_*`・`test_check_*` など）ごとに書き直す
- [x] T051 [P] [US1] `.githooks/scripts/tests/` などの bats のテストを書き直す
- [x] T052 [US1] `check-pytest-scenarios.py`・`check-bats-scenarios.py`・`step-gate.mjs` の対象の一覧に githooks を追加する。すべての project がそろったので、一覧を廃止して全体を対象にする
- [x] T053 [US1] 書き直しの後の JUnit の結果を前と比較し、差が 0 件であることを PR の Verified に記載する。pytest は Allure の結果で比べた。理由は #1094 の計画の Notes

---

## Phase 8: 発見とテストファーストの手順を配布物に入れる（US2・US3, P1）

**Goal**: w-active と w-quick で、計画の前にシナリオに合意し、テストから実装を開始する手順にする。計画と PR のテンプレートを変更する（FR-006〜FR-015・FR-034）

**Independent Test**: [quickstart.md](quickstart.md) の「3. 発見とテストファースト」の 2 件の Issue が期待どおりになる

### テスト

- [x] T054 [P] [US2] w-active と w-quick の SKILL.md に、発見の Step が調査の後・計画のドラフトの前にあることと、シナリオの合意のカードの手順があることを確かめるテストを `plugins/pecot-workflow/cli/tests/skills/` に追加する
- [x] T055 [P] [US2] 計画のテンプレートが `### Context` の直後に `### Scenarios` を持ち、`## PECOT-Workflow` の下が `### Verification` で `### E2E` が無く、`### Files` の作業単位の表の先頭がテストの作成であることを確かめるテストを、テンプレートの今のテストと同じ場所に追加する
- [x] T056 [P] [US3] PR のテンプレートの Verified に、テストの失敗の記録とパスの記録の欄があることを確かめるテストを、テンプレートの今のテストと同じ場所に追加する

### 実装

- [x] T057 [US2] `plugins/pecot-workflow/skills/w-help/references/plan-clarify.md` に発見の手順を追加する。
      シナリオの案の形（Gherkin の記法の Scenario と Given・When・Then、正常の例と境界か失敗の例を 1 つ以上ずつ）、合意のカードの出し方、振る舞いを変更しない Issue で発見を省く条件と、シナリオごとのテストの選び方（[data-model.md](data-model.md) の同じ節）を記載する
- [x] T058 [US2] `plugins/pecot-workflow/skills/w-active/SKILL.md` と `plugins/pecot-workflow/skills/w-quick/SKILL.md` に、調査の後に発見の Step を追加する。詳細は T057 の references へのリンクにする。
      スキルの書き方は `skill-writing` スキルに従う
- [x] T059 [US3] 同じ 2 つの SKILL.md の実装の Step に、テストを最初に commit し、失敗の出力を保存する手順と、実装の後にパスの出力を保存する手順を追加する
- [x] T060 [US2] `plugins/pecot-workflow/cli/templates/comment/plan.md` を、[contracts/distributed-templates.md](contracts/distributed-templates.md) の「計画のテンプレート」のとおりに変更する。
      要約・Scenarios・Approach・Files・Verification の変更と、書き方のコメントの例の書き直しを含める。`plugins/pecot-workflow/skills/w-help/references/plan-clarify.md` の見出しの名前（E2E）も直す
- [x] T061 [US3] `plugins/pecot-workflow/cli/templates/pr/create.md` の Verified に、シナリオごとの節（テスト・失敗の記録・パスの記録）を追加し、今の「CUJ n」の節をシナリオの節にまとめる
- [x] T062 [US2] `plugins/pecot-workflow/skills/w-help/references/cuj-run.md` を、計画の Scenarios の CUJ を、利用者のリポのテストの道具で起点から実行する形に変更する。このリポの `test-cuj` の仕組みは前提にしない（FR-034）。プラグインの写し方と evidence の残し方の節は残す
- [x] T063 [US2] w-plan-reviewer のエージェントの観点に、次の 4 つを追加する。計画の Scenarios の節が合意したシナリオと一致し、シナリオごとに自動テスト（層）か eval かとテストのファイルがあること。Approach が、どの変更でどのシナリオをパスさせるかを書いていること。
      Verification がテストの commit・実装・パスの確認の順になっていること。あわせて、CUJ の Scenario の Given に誰が・流す先が、When に起点が、Then に観測結果があること（FR-017）
- [x] T064 [US2] pecot-workflow の version plan を `.nx/version-plans/` に追加する。計画と PR のテンプレートの節の変更を、利用者向けの変更点として記載する
- [x] T065 [US2] [quickstart.md](quickstart.md) の「3. 発見とテストファースト」を sandbox で実行し、結果を PR の Verified に記載する

---

## Phase 9: libs/scenario-runs と CUJ のテストの実行の仕組みを作る（US4・US6, P2）

**Goal**: Cucumber.js で `.feature` の CUJ のテストを実行する仕組みと、実行の記録・一覧・再実行の選択を `libs/scenario-runs` に作成し、nx の `test-cuj` で実行できるようにする（FR-016〜FR-018・FR-020・FR-027〜FR-029）

**Independent Test**: [quickstart.md](quickstart.md) の「4. CUJ のテストと、再実行の選択」の 1〜10 が期待どおりになる

### テスト

- [x] T066 [P] [US6] 再実行の選択（`no-record`・`changed`・`unknown-files`・`release` の判定）の domain のテストを `libs/scenario-runs/tests/select.test.ts` に作成する。記録の後に変更して元に戻したファイルを選ばないケースを含める
- [x] T067 [P] [US4] `stream-json` の出力から読み込まれたファイルを求める domain のテストを `libs/scenario-runs/tests/read-files.test.ts` に作成する。入力は実際の `claude -p --output-format stream-json --verbose` の出力を fixtures に保存して使う。
      [data-model.md](data-model.md) の「読み込まれたファイルの求め方」の 5 つの取得元と、求められない場合を含める。
      MCP のツールを呼んだ記録が、`libs/workflow-core` と `cli/templates/` のファイルを含むケースを含める
- [x] T068 [P] [US4] 実行の記録の JSON の組み立てのテストを `libs/scenario-runs/tests/record.test.ts` に作成する。
      data-model の欄（`schema` は 1、`kind` は `cuj` か `eval`、`result` は `passed` か `failed`、`read_files.known` が `false` のとき `files` は空）を確かめる
- [x] T069 [P] [US4] コマンドラインの `list`・`select`・`record cuj` のテストを `libs/scenario-runs/tests/cli.test.ts` に作成する。記録する `read_files.files` のどれかが作業ツリーで `HEAD` と違うと `record` が中止するケースと、同じ実行で 2 本の CUJ のテストを続けて記録できるケースを含める
- [x] T070 [P] [US4] `.githooks/pre-commit/check-cuj-features.mjs` のテストを `.githooks/tests/test_check_cuj_features.py` に作成する。
      [contracts/scenario-format.md](contracts/scenario-format.md) の検査の条件（Scenario が 1 つ・Given・When・Then の順・When の doc string・`And` と `But` の数え方）のケースを含める

### 実装

- [x] T071 [US4] `@cucumber/cucumber` と `allure-cucumberjs`（`allure-js-commons` と同じ版）を Context7 で今の文書を読んでから依存に追加する。追加先は `libs/scenario-runs/package.json` とし、Dependabot のアラートの無い版にする
- [x] T072 [US4] `libs/scenario-runs` の nx project を作成する（`project.json`・`package.json`・`tsconfig`・`vitest.config.ts`・`eslint.config.js`・knip の設定）。
      `eslint.config.js` では最初から `test-scenario/steps` を有効にする。`package.json` で `scenario-runs` の `bin` を宣言する。
      `pnpm-workspace.yaml` の `packages` に `libs/scenario-runs` を、ルートの `package.json` の `devDependencies` に `workspace:*` で足す。
      `CLAUDE.md` のリポジトリ構成の表に行を追加する
- [x] T073 [US6] `libs/scenario-runs/src/domain/` に再実行の選択と記録の組み立てを作成する。I/O を含めない
- [x] T074 [US4] `libs/scenario-runs/src/infra/` に git の blob の SHA の読み取り・記録のファイルの読み書き・`stream-json` の読み取り・子の `claude` の起動を作成する
- [x] T075 [US4] `libs/scenario-runs/src/cli.ts` に `list`・`select`・`record cuj` を [contracts/scenario-runs-cli.md](contracts/scenario-runs-cli.md) のとおりに作成する
- [x] T076 [US4] `libs/scenario-runs/src/cucumber/` に、複数のプラグインが使うステップ定義（プラグインの写し・手元の流す先・依頼の文を子のセッションに入力する When・コマンドの行を実行する When）と、`After` の hook から `record cuj` を呼び出す処理を作成する。
      子のセッションには When の step の doc string だけを入力し、`setDefaultTimeout` で step の timeout を延ばす。TypeScript は Cucumber.js の公式の手順どおり `tsx` の ESM の登録で読み込む
- [x] T077 [US4] `.githooks/pre-commit/check-cuj-features.mjs` を `@cucumber/gherkin` で作成し、`.pre-commit-config.yaml` の `files` を `(^|/)cuj/[^/]*\.feature$` にして追加する
- [x] T078 [US4] 各プラグインの `project.json` に `test-cuj` を追加する（`cache: false`）。各プラグインの tests の `cuj/cucumber.mjs` に、`format` の `allure-cucumberjs/reporter` と、共通と固有のステップ定義の `import` を記述する。
      `test` の `dependsOn` に含めず、`.githooks/lib/nx-lanes.sh` のレーンの名前の集め方と `.githooks/ci/list-test-lanes.sh` の対象から外す。`test-cuj` をレーンから外したことを確かめるテストを `.githooks/tests/test_list_test_lanes.py` に追加する
- [x] T079 [US4] `.claude/rules/test-conventions.md` に「CUJ のテストの書式」の節を追加する。[contracts/scenario-format.md](contracts/scenario-format.md) の同じ節を写す
- [x] T080 [US4] pecot-workflow の CUJ のテストを 1 本 `plugins/pecot-workflow/cli/tests/cuj/` に `.feature` で作成し、[quickstart.md](quickstart.md) の「4. CUJ のテストと、再実行の選択」の 1〜10 を実行して、結果を PR の Verified に記載する

---

## Phase 10: 計画のコメントの CUJ を CUJ のテストに書き直す（US4, P2）

**Goal**: 計画のコメントにだけ記述された CUJ のうち、今の製品で有効なものを `.feature` の CUJ のテストにする（FR-019〜FR-021・SC-004）

**Independent Test**: `scenario-runs list --kind cuj` の一覧に、今有効な CUJ がすべて記載され、各 CUJ のテストの記録が `passed` になる

- [ ] T081 [US4] closed の Issue の計画のコメントから CUJ を集め、今の製品で有効か（起点のスキル・ツール・コマンドが今も存在するか、観測結果が今の仕様と合うか）を判定した一覧を `.pecot/work/<Issue番号>/cuj-inventory.md` に作成する。有効でないと判定した CUJ には理由を記載する
- [ ] T082 [P] [US4] 有効な CUJ のうち pecot-workflow の分を `plugins/pecot-workflow/cli/tests/cuj/` に `.feature` で作成し、固有のステップ定義を `cuj/steps/` に作成する。
      検証用のリポとボードを用意する共通のステップ定義（`sandboxTarget()` を含む）を、検証用のリポに書き込む最初の CUJ のテストと一緒に `libs/scenario-runs/src/cucumber/steps/` に作成する
- [ ] T083 [P] [US4] 有効な CUJ のうち pecot-visual の分を `plugins/pecot-visual/cli/tests/cuj/` に同じ形で作成する
- [ ] T084 [P] [US4] 有効な CUJ のうち pecot-tools と pecot-coordinator の分を、それぞれの tests の `cuj/` に同じ形で作成する
- [ ] T085 [US4] 作成した CUJ のテストを `test-cuj --all` で実行し、記録を commit する。合否が失敗の CUJ のテストは、製品の不具合なら起票し、テストの誤りなら修正する
- [ ] T086 [US4] T081 の一覧と `scenario-runs list --kind cuj` の結果を照合し、有効な CUJ がすべて一覧にあることを PR の Verified に記載する

---

## Phase 11: スキルの eval を作る（US5, P2）

**Goal**: pecot-workflow のスキルの 3 つ以上で、`claude plugin eval` の形式の eval を作成し、通過率とその変化を記録する（FR-022〜FR-026・FR-030・SC-005）

**Independent Test**: [quickstart.md](quickstart.md) の「5. eval」が期待どおりになる

### テスト

- [x] T087 [P] [US5] `claude plugin eval --json` の実際の出力を fixtures に保存し、
      `record eval` が `runs`・`pass_rate`・`threshold`・`without_plugin_pass_rate`・`previous_pass_rate` を写すテストを `libs/scenario-runs/tests/record-eval.test.ts` に作成する。
      前の記録が無いとき `previous_pass_rate` が `null` になるケースを含める
- [x] T088 [P] [US6] `select --kind eval --release` がファイルの比較に関わらず全件を選ぶテストを `libs/scenario-runs/tests/select.test.ts` に追加する

### 実装

- [x] T089 [US5] `claude plugin eval` の help と公式の文書を読み、ケースの形・`--eval-dir`・`--runs`・`--threshold`・`--json`・`--mocks` の今の仕様を `.pecot/work/<Issue番号>/eval-spec.md` に記録する。
      research の R6 と違う点があれば research に追記する
- [x] T090 [US5] `libs/scenario-runs/src/cli.ts` に `record eval` を追加し、`select` に `--release` を追加する
- [x] T091 [US5] 対象のスキルを 3 つ以上選ぶ。案は w-quick（Issue と計画の作成）・w-ready（サブタスクの作成）・w-pr（PR の題と説明の作成）とし、GitHub への書き込みは `--mocks` で置き換える。選んだスキルと理由を PR に記載する
- [x] T092 [P] [US5] 選んだスキルごとに `plugins/pecot-workflow/cli/tests/evals/<ケース>/prompt.md` と `graders/*.md` を `claude plugin eval init` の形で作成する。前提は frontmatter と scaffold、操作は本文、結果は graders に記述する
- [x] T093 [US5] pecot-workflow の `project.json` に `test-eval` を追加する（`cache: false`）。T078 と同じく CI のレーンから外す
- [x] T094 [US5] [quickstart.md](quickstart.md) の「5. eval」を実行し、2 回分の記録の変化と通過率を PR の Verified に記載する。ケースごとの閾値を決め、根拠（プラグインを読み込まない実行との差）を記載する

---

## Phase 12: リリースの前の表示と、テストレポートへの記録の表示を作る（US6, P3）

**Goal**: リリースの dry-run で再実行する CUJ のテストと eval を表示し、その記録をリリース版のテストレポートに表示する。今目視で確認している項目を、自動テストか eval に置き換える（FR-025・FR-028・FR-030・FR-031）

**Independent Test**: [quickstart.md](quickstart.md) の「6. リリース」が期待どおりになる

### テスト

- [ ] T095 [P] [US6] `allure` のコマンドが、CUJ のテストの記録を Given・When・Then の step を持つ Allure の結果に、eval の記録を通過率を `parameters` に持つ結果に変換するテストを `libs/scenario-runs/tests/allure.test.ts` に作成する。
      出力を実際の `allure generate` に読ませるケースを含める
- [ ] T096 [P] [US6] release.yml の dry-run が、単位ごとに `select --kind cuj`・`select --kind eval --release` の結果を job summary に表示することを確かめるテストを、release.yml の今のテストと同じ場所に追加する

### 実装

- [ ] T097 [US6] `libs/scenario-runs/src/cli.ts` に `allure` を [contracts/scenario-runs-cli.md](contracts/scenario-runs-cli.md) のとおりに追加する
- [ ] T098 今チャットや PR で目視の合否を報告している確認（スライドの見た目など）を洗い出し、自動テスト（画像の比較・出力の値）か eval に置き換える（FR-031）
- [ ] T099 [US6] `.githooks/scripts/test_report/` のリリース版のテストレポートの作成で、タグのコミットの記録から `scenario-runs allure` を呼び出し、自動テストの結果と並べる。`test-report.yml` の変更が要るときは同じ PR で変更する
- [ ] T100 [US6] `.github/workflows/release.yml` の dry-run に、再実行する CUJ のテストと eval の表示を追加する。表示だけを行い、リリースは中止させない
- [ ] T101 [US6] `.claude/rules/release.md` に、リリースを進める Claude のセッションが、表示された CUJ のテストと eval を実行し、記録を main にマージする手順を追加する
- [ ] T102 [US6] PR を main にマージした後、[quickstart.md](quickstart.md) の「6. リリース」を実行する。`select --kind cuj` で選んだ CUJ のテストの実行と `test-cuj --all` の実行の所要時間を比べ（SC-006）、結果を Issue のコメントに記載する

---

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | 書き直しに Phase 1 の補助と検査を使い、手元のブランチで実行と確認ができる |
| 3 | 1 | スタック可 | Phase 2 と同じ |
| 4 | 1 | スタック可 | Phase 2 と同じ |
| 5 | 1 | スタック可 | Phase 2 と同じ |
| 6 | 1 | スタック可 | Phase 2 と同じ |
| 7 | 1 | スタック可 | Phase 2 と同じ |
| 8 | 1 | スタック可 | 計画のテンプレートの Scenarios・Verification の節と手順を、Phase 1 で改める原則 III と規約の書式に合わせる。sandbox の確認は作業ツリーのプラグインで行える |
| 9 | 1 | スタック可 | `libs/scenario-runs` のテストを Phase 1 の補助で記述し、書式の検査を最初から有効にする |
| 10 | 9 | スタック可 | CUJ のテストを Phase 9 の共通のステップ定義と `test-cuj` で実行し、手元のブランチで記録できる |
| 11 | 9 | スタック可 | eval の記録に Phase 9 の記録と選択の仕組みを使い、手元のブランチで実行できる |
| 12 | 11 | スタック可 | リリースの前の表示に、Phase 11 の `select --release` と eval の記録の形を使う。T095〜T101 は手元のブランチで確認でき、T102 は Phase 12 の PR を main にマージした後に確認する |

### Within Each Phase

- テストのタスクを先に実行し、失敗を確かめてから実装のタスクに進む
- 書き直しのフェーズ（Phase 2〜7）は書き直しの前の JUnit の結果を最初に保存する
- Phase 2〜7 は互いに独立していて、Phase 1 の後にどの順でも並行して進められる

### Parallel Opportunities

- Phase 1 のテストのタスク（T001〜T007）は、別のファイルなので並行して作成できる
- Phase 2〜7 は Phase 8・Phase 9 と並行して進められる
- Phase 10 と Phase 11 は Phase 9 の後に並行して進められる

## Parallel Example: Phase 1

```text
Task: "T001 [P] [US1] step.ts の補助のテストを libs/interface-spec/tests/step.test.ts に追加する"
Task: "T002 [P] [US1] test-scenario/steps の RuleTester のテストを作成する"
Task: "T003 [P] [US1] pytest の補助のテストを作成する"
Task: "T004 [P] [US1] bats の formatter の step のテストを追加する"
```

## Implementation Strategy

### MVP First

1. Phase 1 で書式と検査を用意し、Phase 8 で発見とテストファーストの手順を配布する。この 2 つで、新しい Issue からシナリオの合意とテストファーストが始まる
2. 既存のテストの書き直し（Phase 2〜7）は、規模の大きい project から並行して進める
3. CUJ のテスト・eval・リリースの表示（Phase 9〜12）は、書き直しと並行して進める

### Incremental Delivery

- 書式の検査はテストを書き直した project から有効にする。Phase 7 ですべての project がそろった後に、対象の一覧を廃止する
- `test-cuj`・`test-eval` は CI のレーンに含めないので、追加しても PR の CI の時間は増えない
