---

description: "本文の照合をなくし、利用者のテンプレートを読み込むタスクの一覧"
---

# Tasks: 本文の照合をなくし、利用者のテンプレートを読み込む

**Input**: `specs/033-remove-body-templates/` の設計の文書

**Prerequisites**: plan.md・spec.md・research.md・data-model.md・contracts/check-tools.md・quickstart.md

**Tests**: constitution の原則 III（テストファースト）に従い、実装の前にテストを作成し、失敗を確かめます。チェックのツールの振る舞いは定義書の項目に記載し、テストの `verifies` で ID を参照します。エージェントの振る舞いは `@eval` の Scenario に記述します。

**Organization**: Phase 1 が User Story 1（照合の廃止）、Phase 2 が User Story 2 と User Story 3（利用者のテンプレートの読み込みと、無いときの雛形）です。
User Story 2 と 3 は同じ手順の分岐で、同じ references と Scenario のファイルを変更するため、1 つのフェーズにします。新しい nx project と共通の土台は無いため、Setup と Foundational のフェーズはありません。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 並行して実行できる（別のファイルで、未完了のタスクに依存しない）
- **[Story]**: タスクが属する User Story（US1〜US3）

## Path Conventions

- チェックのツール: `plugins/pecot-workflow/cli/src/commands/`
- 共有の処理: `libs/workflow-core/src/`（pecot-workflow に同梱する）
- 定義書: `plugins/pecot-workflow/interface/authored.yaml`
- pecot の雛形: `plugins/pecot-workflow/cli/templates/{issue,comment,pr}/`
- スキル: `plugins/pecot-workflow/skills/`
- eval の Scenario: `plugins/pecot-workflow/cli/tests/features/`

---

## Phase 1: User Story 1 - 本文の照合の廃止 (Priority: P1) 🎯 MVP

**Goal**: `issue_check`・`issue_comment_check`・`pr_check` が本文をテンプレートと照合せず、本文以外の決まりだけを確かめる

**Independent Test**: 見出しの無い本文を 3 つのツールに渡し、[contracts/check-tools.md](contracts/check-tools.md) の無くなる `code` が返らず、題の接頭辞の項目が今までどおり返ることを確かめる（quickstart の 1）

### Tests for User Story 1

- [x] T001 [US1] plugins/pecot-workflow/interface/authored.yaml の `issue_check`・`issue_comment_check`・`pr_check` から、`template`・`template_text`・`screenshot` の説明と、照合と freeform の項目を削除する。
  削除する項目は、同梱のテンプレートを指すと照らす・差し替えたテンプレートを指す間は当てない・テンプレートを指さないと題と末尾の行を確かめる・`screenshot` の項目・`empty-closes` の 5 つ。
  代わりに、本文の見出しと書き方を照らさないことと、削除した引数を受け付けないことの項目を、3 つのツールに 1 つずつ追加する
- [x] T002 [P] [US1] plugins/pecot-workflow/cli/tests/interface/issue-check.test.ts から、照合・`unknown-template`・`freeform-footer`・`freeform-title`・種類とテンプレートの不一致のテストを削除する。
  見出しも要約も無い本文で本文の `problems` が返らないテスト、接頭辞の無い Task の題で題の項目が返るテスト、`template` を渡すと入力のエラーになるテストを、T001 の項目の `verifies` 付きで追加する
- [x] T003 [P] [US1] plugins/pecot-workflow/cli/tests/interface/issue-comment-check.test.ts から照合のテストを削除し、`<details>` と雛形に無い見出しを含む計画のコメントの本文で `problems` が返らないテストと、`template` を渡すと入力のエラーになるテストを追加する
- [x] T004 [P] [US1] plugins/pecot-workflow/cli/tests/interface/pr.test.ts から照合・`screenshot`・`empty-closes` のテストを削除する。
  Summary に画像の無い本文で `problems` が返らないテスト、閉じる Issue の無い本文で閉じる Issue の項目が今までどおり返るテスト、`screenshot` を渡すと入力のエラーになるテストを追加する
- [x] T005 [US1] T002〜T004 のファイルに絞ってテストを実行し、追加したテストが失敗すること（Red）を記録する

### Implementation for User Story 1

- [x] T006 [US1] plugins/pecot-workflow/cli/src/commands/issue-check.ts から、`template`・`template_text` の引数（`issues` の各項目を含む）と `templateProblems` を削除する。
  ほかに、frontmatter と冒頭のコメントの残りの確かめ、`freeform-footer`・`freeform-title` と `freeformTitle`・`freeformMessage`、照合の `VIOLATION_LABELS` も削除する。
  ツールの `description` からテンプレートに照らす旨の文を削除する
- [x] T007 [P] [US1] plugins/pecot-workflow/cli/src/commands/issue-comment-check.ts から、`template`・`template_text` の引数と `templateProblems`・`VIOLATION_LABELS` を削除し、`description` を合わせる
- [x] T008 [P] [US1] plugins/pecot-workflow/cli/src/commands/pr.ts から、`template`・`template_text`・`screenshot` の引数と `templateProblems` を削除する。
  ほかに、`bodyProblems` の frontmatter の確かめ・`screenshotProblems`・`empty-closes` の確かめも削除する。
  閉じる Issue の有無の確かめ（`closesProblems` の残り）は残す。`description` を合わせる
- [x] T009 [US1] libs/workflow-core/src/domain/template-violations.ts・libs/workflow-core/src/infra/template-sections.ts とそのテストを削除する。
  libs/workflow-core/src/domain/sections.ts から照合だけが使う関数と定数を削除し、`maskCodeAndComments` など照合以外が使うものを残す。
  libs/workflow-core/src/domain/tests/sections.test.ts・sections-python-table.test.ts から削除した関数のテストを削除する。
  libs/workflow-core/src/commands-shared/issue-shared.ts・hint-catalog.ts と plugins/pecot-workflow/cli/src/commands/check-result.ts から照合と削除した引数の参照を削除する。knip で未使用の export が残らないことを確かめる
- [x] T010 [US1] T009 の後に `actions` を build し、workflow-core を同梱する `actions/*/dist/index.js` を commit し直す。
  `pecot-actions:lint-dist` は、commit した dist と build し直した dist が違うと失敗する
- [x] T011 [P] [US1] plugins/pecot-workflow/cli/templates/{issue,comment,pr}/ の 11 本の frontmatter から `template` の鍵を、pr/create.md から `screenshot` の鍵と冒頭のコメントの `screenshot` の行を削除する。
  本文と、冒頭のコメントのほかの行は変えない（research の R5）
- [x] T012 [P] [US1] plugins/pecot-workflow/cli/tests/skills/template-rules.test.ts から、雛形の「例:」を照合の関数で確かめる部分を削除し、「読者:」と「例:」の有無の確かめを残す。
  plugins/pecot-workflow/cli/src/infra/tests/template-store.test.ts と plugins/pecot-workflow/cli/tests/mcp/resources.test.ts を、frontmatter の鍵の削除に合わせる。
  template-store.test.ts の計画の雛形の見出しの確かめ（w-review・w-handoff・c-start が計画のコメントを見分ける見出し）は残す（SC-004）
- [x] T013 [P] [US1] plugins/pecot-workflow/hooks/lib/core/mcp-guidance.sh の `gh pr create`・`gh issue create` を拒否する案内から、テンプレートの照合への言及を削除する
- [x] T014 [US1] スキルから照合を前提にした手順を削除する。
  plugins/pecot-workflow/skills/w-help/references/github-write.md の「差し替えたテンプレートを使うときは `template` にそのパスを指定する」と「`template` と `screenshot` を除いて」、
  plugins/pecot-workflow/skills/w-quick/SKILL.md の「自由形式の Issue の規則」、plugins/pecot-workflow/skills/w-breakdown/SKILL.md と w-help/references/issue-flow-rules.md の自由形式の決まりへの言及、
  w-pr/references/pr-attachments.md の `screenshot` の引数、w-help/references/issue-reopen.md の「`template` を渡さない」の文を直す。
  `git grep -n "template_text\|screenshot\b\|自由形式" plugins/*/skills` で残りを探す
- [x] T015 [US1] plugins/pecot-workflow/interface/generated.json を、T006〜T008 のツールの入力から作り直し、`interface-spec:lint-defs` が通ることを確かめる
- [x] T016 [US1] .nx/version-plans/ に pecot-workflow の major の version plan を追加する。変更する workflow-core と pecot-actions の version plan の要否も、`version-plan` のチェックの決まりで決める。削除した引数と、スキルとサーバを同じバージョンで更新する必要を書く
- [x] T017 [US1] T002〜T004 のテストが通ることを記録する。build したサーバを MCP Inspector の `--cli` で起動し、quickstart の 1 の 3 つの期待結果を確かめる

**Checkpoint**: 3 つのチェックのツールが本文の書式のエラーを返さない。利用者のテンプレートで作成した本文も止まらない

---

## Phase 2: User Story 2・3 - 利用者のテンプレートの読み込みと、無いときの雛形 (Priority: P1・P2)

**Goal**: 利用者のリポに GitHub の Issue・PR のテンプレートがあれば、エージェントがそれを読み込んで本文を作成する。無ければ今までどおりに作成する

**Independent Test**: テンプレートを置いた clone と置かない clone で、w-pr・w-quick の `@eval` の Scenario を実行する（quickstart の 2）

### Tests for User Story 2・3

実装の計画（#1173）で、次の 2 点を変更した。

- T018〜T022・T028 の `@eval` の Scenario は作成せず、変更した文書を読み込んだ子の Claude Code を 1 度起動して確かめる
- T023〜T025 の手順は、w-help の廃止により、各スキルの references に配置する

- [x] T018 [US2] plugins/pecot-workflow/cli/tests/features/steps/eval/example-app.ts に、clone に `.github/pull_request_template.md`・`.github/ISSUE_TEMPLATE/` の Markdown のテンプレート・Issue フォームを置く step を追加する。
  テンプレートの中身は Scenario の DocString で渡す
- [x] T019 [P] [US2] plugins/pecot-workflow/cli/tests/features/w-pr.feature に、`pull_request_template.md` がある clone で PR を頼むと、`create_pull_request` の本文がテンプレートの見出しをすべて含む Scenario を追加する。
  clone にテンプレートが無く、`get_file_contents` が `example-org/.github` の `pull_request_template.md` を返すとき、PR の本文がそのテンプレートの見出しをすべて含む Scenario も追加する
- [x] T020 [P] [US2] plugins/pecot-workflow/cli/tests/features/w-quick.feature に、次の 4 つの Scenario を追加する。
  `type: Bug` のテンプレートと `type` の無いテンプレートがある clone で不具合の修正を頼むと、Issue の本文が `type: Bug` のテンプレートの見出しを含む。
  `type` の無いテンプレートだけが複数ある clone で不具合の修正を頼むと、Issue の本文が名前と説明が不具合の報告に合うテンプレートの見出しを含む。
  Issue フォームがある clone で頼むと、Issue の本文がフォームの項目のラベルを `###` の見出しにした形になる。
  テンプレートの無い clone で小さな修正を頼むと、Issue の本文が `pecot-template://issue/task` の見出しを含まない短い本文になる（research の R4）
- [x] T021 [P] [US3] plugins/pecot-workflow/cli/tests/features/w-pr.feature に、テンプレートの無い clone で PR を頼むと、本文が `pecot-template://pr/create` の見出しを含む Scenario を追加する。
  plugins/pecot-workflow/cli/tests/features/w-ready.feature に、PR のテンプレートだけがある clone で Task の Issue を頼むと、本文が `pecot-template://issue/task` の見出しを含む Scenario を追加する
- [x] T022 [US2] T019〜T021 の Scenario を実行し、T019 と T020 の初めの 3 つが失敗すること（Red）を記録する。T020 の 4 つ目と T021 は今の振る舞いで通ることを記録する

### Implementation for User Story 2・3

- [x] T023 [US2] plugins/pecot-workflow/skills/w-help/references/user-templates.md を作成し、利用者のテンプレートの探し方と選び方を記載する。
  場所（research の R1。リポに無ければ `<owner>/.github` のリポの既定のテンプレート）、Issue の選び方（`type` が種類と合うものを使い、`type` が無ければ `name` と `about`・`description` から選び、合うものが無ければ今までの形。data-model の表）、
  Markdown のテンプレートと Issue フォームへの記入の仕方（research の R3）、題はテンプレートの `title` を使わず pecot の題の決まりに従うこと
- [x] T024 [US2] plugins/pecot-workflow/skills/w-help/references/github-write.md の「Issue を作る」と「PR の作成と更新」の最初の手順に、user-templates.md で利用者のテンプレートを探し、あればそれに記入し、無ければ今までどおり `pecot-template://` の雛形を写す手順を追加する
- [x] T025 [US2] Issue・PR の本文を作成するスキル（w-pr・w-quick・w-ready・w-backlog・w-issueize・w-breakdown）の SKILL.md で、雛形を写す手順を書いている箇所を、github-write.md の手順へのリンクに合わせる。
  w-quick・w-breakdown は、テンプレートが無ければ雛形を使わない短い本文のままにする（research の R4）
- [x] T026 [P] [US3] plugins/pecot-workflow/cli/tests/skills/document-references.test.ts が user-templates.md へのリンクを辿れることを確かめ、必要なら一覧に追加する
- [x] T027 [P] [US2] .claude/rules/github-feature-overlaps.md の `pecot-template://` の雛形の行の「残す理由」を、利用者のリポのテンプレートが無いときの既定と、GitHub にコメントのテンプレートが無いことに書き換える。
  plugins/pecot-workflow/interface/issue-coverage.yaml の `graphql:CreateIssueInput.issueTemplate` の除外の理由を、利用者の Issue テンプレートは作業ツリーのファイルを読んで本文の作成に使うことに直す
- [x] T028 [US2] T019〜T021 の Scenario を実行し、通ることと score を記録する。quickstart の 3 の `git grep` で照合の前提の文が残っていないことを確かめる

**Checkpoint**: 利用者のテンプレートがあるリポでも無いリポでも、エージェントが本文を作成でき、チェックのツールが止めない

---

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | 利用者のテンプレートで作成した本文を、Phase 1 の前の `issue_check` が freeform の決まりで止める。eval は作業ツリーで build したサーバを起動するため、Phase 1 のブランチの上で確かめられる |

### Within Each User Story

- 定義書の項目を先に記載し、テストの `verifies` で参照する
- テストと Scenario を先に作成し、失敗を確かめてから実装する
- テストは変更したファイルに絞って実行する

### Parallel Opportunities

- Phase 1 の T002・T003・T004 は、別のファイルのテストなので並行して作成できる
- Phase 1 の T007・T008 は別のファイルなので並行して実装できる。T011・T012・T013 も並行して変更できる
- Phase 2 の T019・T020・T021 は、T018 の step を使う別の Scenario なので、T018 の後に並行して作成できる

---

## Parallel Example: User Story 1

```text
Task: "issue_check のテスト（plugins/pecot-workflow/cli/tests/interface/issue-check.test.ts）"
Task: "issue_comment_check のテスト（plugins/pecot-workflow/cli/tests/interface/issue-comment-check.test.ts）"
Task: "pr_check のテスト（plugins/pecot-workflow/cli/tests/interface/pr.test.ts）"
```

---

## Implementation Strategy

### MVP First

1. Phase 1（User Story 1）を完了し、チェックのツールが本文の書式で止めないことを確かめる
2. Phase 2 で、利用者のテンプレートを読み込む手順を追加する

### Incremental Delivery

- Phase 1 のリリースが破壊的変更になる。version plan に、削除した引数と、スキルとサーバを同じバージョンで更新する必要を記載する
- Phase 2 は、Phase 1 と同じリリースに含めると、利用者は照合の廃止と同時にテンプレートの読み込みを使える

### PR 1147 との順

- PR 1147 が先にマージされたときは、T001・T003・T007・T009 で計画の h2 の照合と `validateNoFold` も削除する
- この Phase 1 が先にマージされたときは、PR 1147 が main を取り込むときに照合の追加を削除する
