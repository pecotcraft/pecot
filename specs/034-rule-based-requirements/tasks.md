---

description: "公開サイトの要件を、計画で合意した Rule だけから作成するタスクの一覧"
---

# Tasks: 公開サイトの要件を、計画で合意した Rule だけから作成する

**Input**: `specs/034-rule-based-requirements/` の設計の文書

**Prerequisites**: plan.md・spec.md・research.md・data-model.md・contracts/・quickstart.md

**Tests**: 憲章の原則 III（テストファーストのアプローチ）に従い、各フェーズで実装の前にテストケースを作成し、不合格を確かめてから実装します。テストは変更したファイルに絞って実行します。

**Organization**: Phase 1 がテストレベルの定義の修正と付け直しで、clarify の回答（Q3）のとおり最初のフェーズにします。
Phase 2〜6 が User Story ごとのフェーズです。User Story 2 と 6 は、同じツールと Action のページの作成を変更するため、1 つのフェーズにします。
Phase 7 は、Rule に変換・合意し直す振る舞いを、#1214 の下の Issue に起票するフェーズです。新しい nx project は無いため、Setup のフェーズはありません。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 並行して実行できる（別のファイルで、未完了のタスクに依存しない）
- **[Story]**: タスクが属する User Story（US1〜US6）

## Path Conventions

- テストの決まり: `.claude/rules/test-conventions.md`、サイトの手順: `.claude/rules/pages-site.md`
- テストレベルの表: 各 project の root の `test-levels.txt`
- hook とそのテスト: `.githooks/pre-commit/`・`.githooks/tests/`
- テストレポート: `.githooks/scripts/test_report/`
- 要件の収集とサイト: `libs/interface-spec/src/`・`libs/interface-spec/docs/`
- 利用者に配布する手順: `plugins/pecot-workflow/skills/`・`plugins/pecot-workflow/agents/`・`plugins/pecot-workflow/cli/templates/`

---

## Phase 1: Foundational - テストレベルの定義と付け直し（FR-017）

**Purpose**: テストレベルの定義を ISTQB CTFL v4.0.1 の 2.2.1 と 5.1.6 に沿って修正し、すべてのテストのテストレベルを付け直す。Phase 2 の決まりと Phase 7 の起票は、この定義を前提にする

**Independent Test**: quickstart の 1。`check-test-levels` が通り、`test-conventions.md` の定義が research.md の R1 の表と一致する

### Tests for Phase 1

- [x] T001 [P] .githooks/tests/test_report_generate.py の、テストピラミッドの `layers` を確かめるテストの期待結果を、`["component", "component-integration", "system", "system-integration"]` に直す（research.md の R1）
- [x] T002 [P] libs/scenario-runs/tests/features/test-levels.feature の、テストピラミッドの段の Scenario の Then を「下から component・component-integration・system・system-integration の 4 段になる」に直し、
      libs/scenario-runs/tests/features/steps/test-levels.steps.ts の step の文と期待結果を合わせる
- [x] T003 T001・T002 のテストに絞って実行し、不合格になることを記録する

### Implementation for Phase 1

- [x] T004 .githooks/scripts/test_report/allurerc.mjs の `testingPyramid` の `layers` を、`component`・`component-integration`・`system`・`system-integration` の順にする
- [x] T005 .claude/rules/test-conventions.md の「テストレベル」の節を、research.md の R1 の表と計画の Q1・Q2 の答えのとおりに直す。
  コンポーネントテストは、I/O の境界だけをスタブに置き換える（憲章 IX）。
  テストレベルはテスト対象と目的で決め、外部のシステムとの受け渡しを確かめるテストをシステム統合テスト、build した配布物を起点から起動するテストをシステムテスト、
  部品をつなぐテストをコンポーネント統合テストにする。実物の git をテストの環境として使うだけのテストは、システム統合テストにしない。外部のシステムをスタブ・シミュレータ（偽の実行ファイル・偽のサーバ）に置き換えたテストは、コンポーネント統合テストにする。
  外部のシステムとして数えるのは、製品の依存の外で別に入れるもの（git・Chromium・npm の CLI・aws など）と外部のサービスだけにし、node_modules の依存（allure・textlint など）は数えない。
  「広さの順」の項目を削除し、ピラミッドの段の順は 5.1.6 の粒度と実行時間で決めることと、「Then を観測できるいちばん低いテストレベル」の低さはこの段の高さで決めることを記載する。
  1 つのファイルにテストレベルが混ざるときは、ピラミッドのいちばん上の段のテストレベルにする。シラバスの版を v4.0.1 にする。
  同じファイルの「シナリオごとのテストの選び方」と、plugins/pecot-workflow/skills/w-help/references/plan-clarify.md のテストレベルの選び方の文を、この並びに合わせる。research.md の R1 の段の順の理由も同じ形に直す
- [x] T006 [P] plugins/pecot-workflow/test-levels.txt の `system-integration` と `system` の行と、実物の外部のシステムを起動する `component`・`component-integration` の行を T005 の定義で見直す。
      偽の `gh`・偽の GitHub のサーバ・偽の awscli で動かすテストは `component-integration` に、
      実物の git・Chromium などとの受け渡しを確かめるテストは `system-integration` に、配布物を起点から起動するテストは `system` に、git をテストの環境として使うだけのテストは `component-integration` か `component` にする
- [x] T007 [P] plugins/pecot-visual/test-levels.txt の行を、T006 と同じく見直す
- [x] T008 [P] plugins/pecot-tools/test-levels.txt と actions/test-levels.txt の行を、T006 と同じく見直す
- [x] T009 [P] 次の 7 つの `test-levels.txt` の行を、T006 と同じく見直す。
  .githooks/test-levels.txt・.nx/nx-release/test-levels.txt・libs/interface-spec/test-levels.txt・
  libs/ja-writing/test-levels.txt・libs/scenario-runs/test-levels.txt・libs/text-rules/test-levels.txt・libs/workflow-core/test-levels.txt
- [x] T010 [P] `git ls-files '*.feature'` の `.feature` のうち、
      `@system-integration` のタグがある Scenario と Feature（libs/scenario-runs/tests/features/allure.feature・release-summary.feature・test-levels.feature、
      libs/text-rules/tests/features/feature-text.feature）を T005 の定義で見直す。
  test-levels.feature の、タグの値を例として使う DocString の中身は変えない
- [x] T011 T001・T002 のテストと `python3 .githooks/pre-commit/check-test-levels.py` を実行し、合格を確かめる。T006〜T010 で付け直した行の数を、テストレベルごとに PR の本文に記載する

**Checkpoint**: テストレベルの定義が 2.2.1 と 5.1.6 に沿い、すべてのテストがその定義で付け直されている

---

## Phase 2: User Story 4 - テストレベルごとのテストの決まり (Priority: P1)

**Goal**: 利用者に配布する pecot-workflow の手順に、4 つのテストレベルそれぞれの扱いを表で記載し、このリポの決まりからその表を指す（FR-008〜FR-011）

**Independent Test**: quickstart の 6 の前半。`plan-clarify.md` に contracts/test-level-rules.md の表があり、`test-conventions.md` からその表へ案内がある

### Tests for User Story 4

- [x] T012 [P] [US4] plugins/pecot-workflow/cli/tests/skills/test-level-rules.test.ts を作成し、
      plugins/pecot-workflow/skills/w-help/references/plan-clarify.md のテストレベルごとの表の 4 行の「Rule のシナリオとしてだけ作成するか」が、contracts/test-level-rules.md と一致することを確かめるテストケースを書く
- [x] T013 [P] [US4] T012 のファイルに、plugins/pecot-workflow/agents/w-plan-reviewer.md の点検の項目に、システムテストとシステム統合テストのシナリオが Rules の Rule の下にあることの確かめがあることを確かめるテストケースを足す
- [x] T014 [US4] T012・T013 に絞ってテストを実行し、不合格になることを記録する

### Implementation for User Story 4

- [x] T015 [US4] .claude/rules/test-conventions.md の「テストレベル」の節に、plan-clarify.md の「テストレベルごとの決まり」の表への案内と、サイトの要件からのリンクの決まりを記載する。
  同じファイルの「スキルの eval」から「計画のシナリオには使わない」を削除する。1 スキル 1 本の決まりは残す（research.md の R7）。
  同じファイルの末尾の節の見出し「従う考え方」を、中身を表す「振る舞いの項目とテストを双方向に追跡する」に変更する。表の中身は変更しない（2026-12-16 の利用者の決定）
- [x] T016 [US4] plugins/pecot-workflow/skills/w-help/references/plan-clarify.md に「テストレベルごとの決まり」の節を立て、contracts/test-level-rules.md の表を記載する。案のシナリオのテストレベルを選ぶ文に、システムテストとシステム統合テストは Rule の下にだけ書くことを足す
- [x] T017 [P] [US4] plugins/pecot-workflow/agents/w-plan-reviewer.md の点検の項目に、システムテストとシステム統合テストのシナリオが Rules の Rule の下にあることを足す（research.md の R10）
- [x] T018 [P] [US4] plugins/pecot-workflow/cli/templates/comment/plan.md の、シナリオの名前の後ろに書くテストレベルの説明を、T016 の決まりに合わせる。見出しの構成は変えない
- [x] T019 [US4] T012・T013 のテストを実行し、合格を確かめる

**Checkpoint**: このリポと利用者のリポの両方で、テストレベルごとの決まりを plan-clarify.md の 1 つの表で読める

---

## Phase 3: User Story 1 - 計画で合意した Rule だけが要件として表示される (Priority: P1) 🎯 MVP

**Goal**: `@req-<番号>` を付与した配布物の Rule だけを、Feature の名前と同じ主題のページの「機能要件」の表に表示し、要件ごとにテストレポートの絞り込みへリンクする（FR-001〜FR-004・FR-013・FR-014）

**Independent Test**: quickstart の 2・3・4・5。要件の数と、識別子を付与した Rule の数が一致し、リンク先にその Rule のシナリオの結果だけが表示される

### Tests for User Story 1

- [x] T020 [P] [US1] .githooks/tests/test_check_features.py に、contracts/requirement-tag.md の「チェック」の 3 つのエラー（識別子の重複・形式・場所）を、表の出力の文で確かめるテストケースを追加する。
      `@req-007` を付与した Rule が 1 つだけの `.feature` が、`plugins/` と `libs/` のどちらでも通るテストケースも追加する
  - 計画のコメントの Rules に従い、Rule 1 のシナリオ（libs/scenario-runs/tests/features/requirements.feature）に置き換えた
- [x] T021 [P] [US1] libs/interface-spec/tests/requirements.test.ts を作成し、data-model.md の「要件」と「シナリオ」の欄を、Rule が 2 つ（識別子あり・なし）と Rule の外の Scenario がある Gherkin の文書から組み立てるテストケースを書く。
  識別子の無い Rule と Rule の外の Scenario を収集しないこと、`level` が Feature のタグを受け継ぐこと、`eval` が `@eval` で真になることを確かめる。libs/interface-spec/test-levels.txt に `component tests/requirements.test.ts` を足す
- [x] T022 [P] [US1] libs/interface-spec/tests/cli.test.ts に、`interface-spec requirements` を一時のファイルの木（`plugins/a/x.feature`・`actions/y.feature`・`libs/z/w.feature`）で実行し、
      `libs/` の要件を含まない JSON の配列を標準出力に返すことと、2 つの Rule に同じ識別子があると失敗して重複を報告することを確かめるテストケースを書く
  - 計画のコメントの Rules に従い、Rule 2 のシナリオ（libs/interface-spec/tests/features/requirements.feature）に置き換えた。cli.test.ts は使い方の文言だけを直した
- [x] T023 [P] [US1] .githooks/tests/test_report_generate.py に、`@req-001` のタグの結果が 2 件、`@req-002` が 0 件の Allure の結果から、
      `test-report/requirements.json` に `{"req-001": 2}` を記載するテストケースを追加する（data-model.md の「要件ごとの結果」）
  - 計画のコメントの Rules に従い、Rule 3 のシナリオ（libs/scenario-runs/tests/features/requirements.feature）に置き換えた
- [x] T024 [P] [US1] 要件の JSON から、主題のページの「機能要件」の表に、
      識別子・Rule の文・`test-report/index.html?tags=%40req-<番号>` のリンクを描くことを確かめるテストケースを書く（contracts/site-pages.md）
  - 計画のコメントの Rules に従い、Rule 4 のシナリオ（libs/interface-spec/tests/features/requirements.feature）に置き換えた
- [x] T025 [US1] T020〜T024 に絞ってテストを実行し、不合格になることを記録する

### Implementation for User Story 1

- [x] T026 [US1] .githooks/pre-commit/check-features.mjs に、contracts/requirement-tag.md の 3 つのチェックを足す。重複は `libs/` を含むすべての `.feature` で確かめる
- [x] T027 [P] [US1] libs/interface-spec/src/infra/features.ts を作成し、`plugins/**/*.feature` と `actions/**/*.feature` を読み、`@cucumber/gherkin` で解析した文書を返す。
      libs/interface-spec/package.json に `@cucumber/gherkin` を足す
- [x] T028 [US1] libs/interface-spec/src/domain/requirements.ts を作成し、解析した文書から data-model.md の「要件」の配列を組み立てる。識別子の重複は、2 つの場所を含むエラーにする
- [x] T029 [US1] libs/interface-spec/src/cli.ts に `requirements` のコマンドを足し、T028 の配列を JSON で標準出力に返す。重複のときは終了コードを 1 にする
- [x] T030 [US1] .githooks/scripts/test_report/generate.py で、レポートを作成するときに、`@req-` で始まる `tag` のラベルごとの結果の数を `test-report/requirements.json` に記載する
- [x] T031 [US1] libs/interface-spec/docs/_ext/iface_defs.py で、`interface-spec requirements` の JSON を読み、要件を sphinx-needs の need（型 `req`）にして、
  Feature の名前と同じ主題のページ（製品の共通仕様・MCP のツール・Action）の「機能要件」の表に表示する（research.md の R4）。
  表は要件の行だけにし、要件の無いページには見出しも表も表示しない。`interface-spec requirements` は、主題に当たらない Feature の名前で止める。
  libs/interface-spec/docs/conf.py の `needs_types` に `req` を足し、JSON の場所を `iface_requirements` に設定する。
  libs/interface-spec/project.json の `docs` の target で、sphinx-build の前に `requirements` を実行して JSON を `docs/_generated/requirements.json` に書く
- [x] T032 [US1] T031 の「機能要件」の表に、閲覧のときに `test-report/requirements.json` を読み、結果の数が 0 かキーの無い要件に、結果が無いことを表示する JavaScript を libs/interface-spec/docs/_static/ に足す。ファイルを読めないときは、リンクだけを表示する
- [x] T033 [US1] 今ある `.feature` の Rule 19 件（plugins/pecot-tools/cli/tests/features/pecot-tools-aws-read.feature の 2 件、
      plugins/pecot-visual/cli/tests/features/section-animation.feature の 1 件、plugins/pecot-workflow/cli/tests/features/plan-comment.feature の 1 件、
      plugins/pecot-workflow/cli/tests/features/workflow-template-conditions.feature の 3 件、libs/scenario-runs/tests/features/ の 8 件、
      libs/text-rules/tests/features/feature-text.feature の 4 件）を、承認済みの計画のコメントの Rules と照らす。
  照らせた Rule だけに `@req-001` から順に識別子を付与する。照らした計画のコメントの URL と、照らせなかった Rule を PR の本文に記載する（research.md の R8）
- [x] T034 [P] [US1] .claude/rules/pages-site.md に、要件の表の作成と、`requirements.json` の記載を足す。
      specs/030-allure-test-report/contracts/test-report.md の「定義書の項目からのリンク」の行を、contracts/requirement-tag.md の「テストレポートへのリンク」の形に置き換える
- [x] T035 [US1] T020〜T024 のテストを実行して合格を確かめ、quickstart の 2〜5 を実行して結果を PR の本文に記載する

**Checkpoint**: 主題のページの「機能要件」の表に、照らせた Rule だけが要件として表示され、テストレポートの絞り込みにリンクする

---

## Phase 4: User Story 2・6 - 振る舞いの項目を外し、ツールと Action のページを人が読む文章にする (Priority: P1)

**Goal**: ツールと Action のページから、振る舞いの項目・そのリンク・定義書の summary と details を外し、サイト用の文章と入力と出力の表を表示する（FR-005・FR-015・FR-016・FR-018）

**Independent Test**: quickstart の 4 の 2 つ目。ツールのページを開き、冒頭の文章で何をするかといつ使うかが分かり、振る舞いの項目と作りの説明が無い

### Tests for User Story 2・6

- [ ] T036 [P] [US2] libs/interface-spec/docs/tests/test_iface_defs.py の、振る舞いの項目の need とテストレポートへのリンクを描くテストを、描かないことを確かめるテストに直す。入力と出力の表の列が名前・型・必須・既定値だけになることを確かめるテストケースを足す。
  libs/interface-spec/tests/allure-reporter.test.ts に、`verifies` のテストの結果に tms のリンクが無く、tag は残ることを確かめるテストケースを足す
- [ ] T037 [P] [US6] libs/interface-spec/docs/tests/test_site_text.py を作成し、contracts/site-pages.md の「チェック」のうち pytest の 4 つ（文章のファイルの無いツール・Action・resource、対応するものの無い文章のファイル、
      冒頭の段落が 3 文以上の文章、SKILL.md と MCP ツールの description の文をそのまま含む文章）を確かめるテストケースを書く
- [ ] T038 [P] [US6] libs/interface-spec/tests/validate.test.ts に、定義書の項目と resource に `summary`・`details` の欄があるとエラーになるテストケースと、
  `behaviors` が空の項目が通るテストケースを足し、2 つの欄の日本語の確かめのテストを削除する。
  libs/interface-spec/tests/field-map.test.ts の `definedFields()` の期待結果から `summary`・`details` を外す
- [ ] T039 [US2] T036〜T038 に絞ってテストを実行し、不合格になることを記録する

### Implementation for User Story 2・6

- [ ] T040 [US6] libs/interface-spec/docs/text/<plugin>/<名前>.rst に、MCP のツール・Action・resource ごとのサイト用の文章を作成する。contracts/site-pages.md の「サイト用の文章」に従い、冒頭の 2 文で何をするものかといつ使うものかを記載し、引数の意味のうち利用者に要るものを続ける。
  今の summary・details の文は写さず、人が読む文章として書き直す。japanese-writing スキルに従い、textlint を通す
- [ ] T041 [US2] libs/interface-spec/docs/_ext/iface_defs.py から、`behavior` の need・`report_href`・`report_cell`・`_behavior_table` など振る舞いの項目を描く処理と、summary・details を読む処理を削除する。
      ページの冒頭に T040 の文章を取り込み、入力と出力の表から説明の列を削除する。
  libs/interface-spec/docs/conf.py の `needs_types` から `behavior` を削除する。
  libs/interface-spec/src/vitest/verifies.ts の `tms` と、libs/interface-spec/src/vitest/allure-reporter.ts の `links.tms` を削除する。tag は残す
- [ ] T042 [US6] 次の 4 つの定義書のすべての項目と resource から `summary`・`details` を削除する。
  plugins/pecot-workflow/interface/authored.yaml・plugins/pecot-visual/interface/authored.yaml・
  plugins/pecot-tools/interface/authored.yaml・actions/interface/authored.yaml。
  libs/interface-spec/src/domain/schema.ts と libs/interface-spec/src/domain/validate.ts から、2 つの欄の定義と日本語の確かめを削除し、欄があればエラーにする。
  libs/interface-spec/src/domain/field-map.ts の対応表から 2 つの欄を外す。schema.ts の `behaviors` の `min(1)` を外す（research.md の R5）
- [ ] T043 [P] [US6] .claude/rules/pages-site.md に、サイト用の文章の場所と書き方（contracts/site-pages.md）を記載する。
  同じファイルの、振る舞いの項目の「テスト」の列から `?tags=<ID>` へ移り、`permalink.html?id=<ID>` へ戻る説明を、「機能要件」の表の要件と `?tags=%40req-<番号>` の形に書き直す
- [ ] T044 [US2] T036〜T038 のテストと `pnpm exec nx run interface-spec:lint-defs` を実行して合格を確かめ、quickstart の 4 を実行して、ツールと Action のページに振る舞いの項目・summary・details が無いことを PR の本文に記載する（SC-002）

**Checkpoint**: サイトに振る舞いの項目が表示されず、ツールと Action のページが人が読む文章になる

---

## Phase 5: User Story 3 - スキルの紹介ページから eval の結果をたどれる (Priority: P2)

**Goal**: 利用者に配布するすべてのスキルの紹介のページを作成し、そのスキルの要件と eval の結果へリンクする（FR-007）

**Independent Test**: quickstart の 4 の 3 つ目。すべてのスキルに紹介のページがあり、eval のシナリオのある要件があるスキルにだけ eval の結果へのリンクがある

### Tests for User Story 3

- [ ] T045 [P] [US3] libs/interface-spec/docs/tests/test_requirements.py に、`@eval` のシナリオのある要件があるスキルの紹介のページに、その要件のテストレポートへのリンクを eval の結果として描くことと、無いスキルに eval が無いことを描くことを確かめるテストケースを足す（research.md の R7）
- [ ] T046 [P] [US3] libs/interface-spec/docs/tests/test_site_text.py に、`plugins/*/skills/*/SKILL.md` のスキルごとに `libs/interface-spec/docs/text/<plugin>/<スキル>.rst` があることを確かめるテストケースを足す
- [ ] T047 [US3] T045・T046 に絞ってテストを実行し、不合格になることを記録する

### Implementation for User Story 3

- [ ] T048 [US3] libs/interface-spec/docs/text/<plugin>/<スキル>.rst に、`plugins/*/skills/*/SKILL.md` のすべてのスキルの紹介の文章を作成する。SKILL.md の description と本文は写さず、そのスキルで何ができるかといつ使うかを、人が読む文章で記載する（spec の Assumptions）
- [ ] T049 [US3] libs/interface-spec/docs/_ext/ に、スキルの一覧と紹介のページの作成を足す。ページには T048 の文章と、Feature の名前がスキルの名前と同じ `.feature` の要件へのリンクを表示し、`eval` が真のシナリオがある要件のリンクを eval の結果として表示する
- [ ] T050 [US3] T045・T046 のテストを実行して合格を確かめ、quickstart の 4 ですべてのスキルの紹介のページを確かめた結果を PR の本文に記載する（SC-004）

**Checkpoint**: スキルごとの紹介のページから、スキルの要件と eval の結果をたどれる

---

## Phase 6: User Story 5 - 実装の途中で追加する振る舞いを、利用者と合意してから要件にする (Priority: P2)

**Goal**: 計画の承認の後に Rules に無いシステムテストかシステム統合テストが要るとき、エージェントが Rule とシナリオを利用者と合意してから作成する（FR-012・FR-013）

**Independent Test**: quickstart の 6 の後半。w-active と w-quick の実装の Step に、research.md の R10 の手順がある

### Tests for User Story 5

- [x] T051 [US5] plugins/pecot-workflow/cli/tests/skills/test-level-rules.test.ts に、w-active と w-quick の SKILL.md の実装の Step が、plan-clarify.md の実装の途中の Rule の追加の手順へリンクし、
      その手順に research.md の R10 の 4 つの手順があることを確かめるテストケースを足す
- [x] T052 [US5] T051 に絞ってテストを実行し、不合格になることを記録する

### Implementation for User Story 5

- [x] T053 [US5] plugins/pecot-workflow/skills/w-active/SKILL.md と plugins/pecot-workflow/skills/w-quick/SKILL.md の実装の Step に、research.md の R10 の 4 つの手順を足す。
      詳しい手順は plugins/pecot-workflow/skills/w-help/references/plan-clarify.md に置き、SKILL.md からリンクする（skill-writing スキル）
- [x] T054 [US5] T051 のテストを実行し、合格を確かめる

**Checkpoint**: 実装の途中で追加する Rule は、利用者の合意を経てから計画と `.feature` に入る

---

## Phase 7: Rule への変換と合意し直しの起票（FR-006・FR-014・FR-019）

**Purpose**: Rule に変換する振る舞いの項目と、Rule に合意し直すテストを、確かめる対象ごとに #1214 の下の Issue に起票する

**Independent Test**: #1214 の sub-issue に、対象ごとの Issue があり、各 Issue の本文に対象の振る舞いの項目の ID と、Rule の外のシステムテスト・システム統合テストのファイルか Scenario の名前がある

- [x] T055 main の `.feature` と `test-levels.txt` から、Rule の下に無いシステムテストとシステム統合テストを、確かめる対象（スキル・MCP ツール・ワークフローの雛形・製品・開発の道具）ごとに数える。`libs/` などの開発の道具の分も含める（research.md の R9）
- [x] T056 定義書の振る舞いの項目を、確かめる対象（MCP ツール・Action・製品）ごとに数える。製品は、定義書の最上位の `common_behaviors` の項目を受け持つ（research.md の R5）
- [x] T057 T055・T056 と、T033 で照らせなかった Rule を、確かめる対象ごとに 1 つの Issue にまとめ、w-ready で #1214 の下に起票する。本文には、対象の振る舞いの項目の ID、Rule の外のテスト、照らせなかった Rule を記載する。
  振る舞いの項目を含む Issue には、Phase 4 の Issue を前提（blocked by）に付ける（research.md の R5）
  GitHub は 1 つの Issue の sub-issue を 100 件までに制限している。#1214 の sub-issue が 100 件になったので、93 件目の #1368（`libs/workflow-core`）は #1223 の sub-issue にした

**Checkpoint**: Rule に変換・合意し直すものが、すべて #1214 の下の Issue にある

---

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | テストレベルごとの決まりの表は、Phase 1 で直したテストレベルの定義を前提に書く。Phase 1 のブランチの上で文書を書ける |
| 4 | 3 | スタック可 | 振る舞いの項目の need を削除すると、サイトの要件は Phase 3 の「機能要件」の表の要件だけになる。Phase 3 のブランチの上で、サイトを手元で作成して確かめられる |
| 5 | 4 | スタック可 | スキルの紹介ページは、Phase 4 で作る `docs/text/` の文章のファイルと、その有無を確かめる pytest を使う。Phase 4 のブランチの上で作成できる |
| 6 | 2 | スタック可 | w-active・w-quick の手順は、Phase 2 で plan-clarify.md に記載するテストレベルごとの表を参照する |
| 6 | 3 | スタック可 | 合意した追加の Rule に、Phase 3 で決める要件の識別子を付与し、`check-features` で確かめる |
| 7 | 1 | スタック不可 | 起票する Issue の範囲は、main のテストレベルで Rule の外のシステムテストとシステム統合テストを数えて決める。開発ブランチに入る前の値で起票すると、レビューで値が変わったときに Issue の範囲がずれる |
| 7 | 3 | スタック不可 | 照らせなかった Rule は、main に入った T033 の結果で決まる。開発ブランチに入る前に起票すると、レビューで照らした結果が変わったときに Issue がずれる |

### Within Each Phase

- テストケースを先に作成し、不合格を確かめてから実装する
- テストは変更したファイルに絞って実行する
- サイト用の文章とスキルの紹介の文章は、japanese-writing スキルを読んでから書く

### Parallel Opportunities

- Phase 1 の T001・T002 は別のファイルのテストなので、並行して作成できる。T006〜T010 は別の `test-levels.txt` と `.feature` なので、T005 の後に並行して見直せる
- Phase 3 の T020〜T024 は別のファイルのテストなので、並行して作成できる。T027 と T030 は別の project なので並行して実装できる
- Phase 4 の T036〜T038 は並行して作成できる
- Phase 3 は前提が無いので、Phase 1・2 と並行して進められる

---

## Parallel Example: Phase 1

```text
Task: "test_report_generate.py のピラミッドの段の期待結果（.githooks/tests/test_report_generate.py）"
Task: "テストピラミッドの段の Scenario（libs/scenario-runs/tests/features/test-levels.feature）"
```

## Parallel Example: User Story 1

```text
Task: "要件の識別子のチェック（.githooks/tests/test_check_features.py）"
Task: "要件の組み立て（libs/interface-spec/tests/requirements.test.ts）"
Task: "requirements のコマンド（libs/interface-spec/tests/cli.test.ts）"
Task: "要件ごとの結果の JSON（.githooks/tests/test_report_generate.py）"
Task: "要件の表（libs/interface-spec/tests/features/requirements.feature の Rule 4）"
```

---

## Implementation Strategy

### MVP First

1. Phase 3（User Story 1）で、照らせた Rule だけが主題のページの「機能要件」の表に表示され、テストレポートにリンクする状態にする
2. Phase 4 で振る舞いの項目をサイトから外し、要件を Rule の 1 か所にする

### Incremental Delivery

- Phase 1 → Phase 2 で、テストレベルの定義と決まりを先にそろえる
- Phase 3 → Phase 4 → Phase 5 で、サイトを要件・ツールと Action・スキルの順に変える
- Phase 6 で、実装の途中の Rule の追加を利用者に配布する
- Phase 7 の Issue で、振る舞いの項目と Rule の外のテストを Rule に変換・合意し直す。すべて変換した後の `behaviors`・`verifies`・`lint-defs` の削除は、その Issue の側で行う（FR-006）
