---

description: "利用者が作成する GitHub App を 1 つにするタスクの一覧"
---

# Tasks: 利用者が作成する GitHub App を 1 つにする

**Input**: `specs/032-single-github-app/` の設計の文書

**Prerequisites**: plan.md・spec.md・research.md・data-model.md・contracts/app-create.md・quickstart.md

**Tests**: constitution の原則 III（テストファースト）に従い、実装の前にテストを作成し、失敗を確かめます。公開面の振る舞いは定義書の項目に記載し、テストの `verifies` で ID を参照します。

**Organization**: User Story ごとに 1 つのフェーズにします。Phase 3 と Phase 7 は、どちらも User Story 5（移行）です。雛形の変更（Phase 4）の前に、このリポと検証用のリポに新しい鍵を登録する必要があるためです。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 並行して実行できる（別のファイルで、未完了のタスクに依存しない）
- **[Story]**: タスクが属する User Story（US1〜US5）

## Path Conventions

- MCP のツールの定義: `plugins/pecot-workflow/cli/src/commands/`
- ドメインの処理: `libs/workflow-core/src/domain/`（pecot-workflow に同梱する）
- インフラの処理: `plugins/pecot-workflow/cli/src/infra/`
- 雛形: `actions/templates/`。写しは `plugins/pecot-workflow/cli/templates/workflow/` と `.github/workflows/`
- 定義書: `plugins/pecot-workflow/interface/authored.yaml`・`actions/interface/authored.yaml`

---

## Phase 1: manifest と権限の比較（Foundational）

**Purpose**: app_create（US1）と workflow_doctor（US3）が共有する manifest と、権限の比較の処理を作成する

- [x] T001 [P] manifest の組み立てのテストを libs/workflow-core/src/domain/tests/app-manifest.test.ts に作成する。
  `name` が `pecot-workflow-<owner>` に、`redirect_url` が `http://127.0.0.1:<port>/callback` に置き換わること、ほかの項目が同梱の manifest の値から変わらないことを確かめる
- [x] T002 [P] manifest と雛形の権限の一致のテストを plugins/pecot-workflow/cli/tests/app-manifest-permissions.test.ts に作成する。
  `default_permissions` が、`plugins/pecot-workflow/cli/templates/workflow/` の `pecot-github-ops.yml` と `pecot-board-sync.yml`（`actions/templates/` の写し）の
  トークンの発行の `permission-*` の和と一致し、値が雛形の指定する最も強い値（`contents` は `write`）であることを確かめる。
  同梱の manifest の `public` が `false` であること、`hook_attributes` と `default_events` が無いことも確かめる
- [x] T003 [P] 権限の比較のテストを libs/workflow-core/src/domain/tests/app-permissions.test.ts に作成する。インストールの `permissions` を manifest の権限と比べ、無い権限と弱い権限（`read` と `write`）を不足として返すことを確かめる
- [x] T004 manifest を plugins/pecot-workflow/cli/templates/app/manifest.json に作成する。`name`・`url`・`redirect_url`・`public` は data-model.md の manifest の表のとおり、
  権限は research の R5 の表のとおり（`organization_projects: write`・`contents: write`・`issues: read`・`pull_requests: read`・`secrets: read`・`actions_variables: read`）にする
- [x] T005 manifest の組み立てと権限の比較を libs/workflow-core/src/domain/app-manifest.ts に実装し、T001〜T003 のテストを通す

**Checkpoint**: manifest と雛形の権限の一致を、テストが確かめる

---

## Phase 2: User Story 1 - GitHub App の作成と認証情報の登録 (Priority: P1) MVP

**Goal**: 利用者が端末で `app_create` を実行し、1 つのリンクから App を作成すると、鍵がリポに登録される

**Independent Test**: テストで、`app_create` が `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` を登録し、秘密鍵を結果・ログに含めないことを確かめる。実物の作成画面での確認は、quickstart.md の手順 1〜3 で行う

### Tests for User Story 1

- [x] T006 [US1] `app_create` の項目（入力・処理・結果・エラーの code）を contracts/app-create.md のとおりに plugins/pecot-workflow/interface/authored.yaml に記載する
- [x] T007 [P] [US1] state の照合と、一時コードの受け取りのテストを plugins/pecot-workflow/cli/src/infra/tests/app-callback-server.test.ts に作成する。127.0.0.1 の HTTP サーバが、manifest を作成画面へ POST し、
  state を送信先の URL のクエリに指定するフォームのページを返すこと、送信先が `owner_type` の `organization` では `organizations/<owner>/settings/apps/new`、`user` では `settings/apps/new` になること、`/callback` で state が一致しないときに交換しないことを確かめる
- [x] T008 [P] [US1] `app_create` のテストを plugins/pecot-workflow/cli/tests/interface/app-create.test.ts に作成する。モックは conversions の HTTP と gh の外部プロセスの境界だけに使い、`verifies` で T006 の項目の ID を参照する。成功のときの結果、
  呼び直しで `/callback` の受け取りを待つこと、
  `elicitation-unsupported`・`invalid-repos`・`permission-missing`・`already-registered`・`declined`・`timeout`・`state-mismatch`・`conversion-failed`・`register-failed` の `problems` を確かめる。
  事前の確認で止まる 4 つは、作成画面の URL を提示しないことも確かめる
- [x] T009 [US1] 登録先の決定のテストを plugins/pecot-workflow/cli/tests/interface/app-create.test.ts に追加する。組織の有料のプランでは `gh variable set`・`gh secret set` を `--org <組織> --repos <リポ>` で 1 回ずつ実行すること、
  GitHub Free の組織の private のリポ・`owner_type: user`・`registration: repository` では `--repo` でリポごとに実行すること、両方が混ざる `repos` では両方を実行することを確かめる
- [x] T010 [US1] 秘密鍵が結果・ログ・ファイルに出ないことのテストを plugins/pecot-workflow/cli/tests/interface/app-create.test.ts に追加する。結果の JSON と標準エラーに `BEGIN RSA PRIVATE KEY` が無いこと、gh の引数に秘密鍵が無く、標準入力で入力されることを確かめる
- [x] T011 [P] [US1] plugins/pecot-workflow/cli/tests/parity/tools.ts の `TOOL_NAMES` に `app_create` を追加し、
  plugins/pecot-workflow/cli/tests/parity/ のシナリオと golden に `app_create` の `invalid-repos` の呼び出しを追加する。scenario.test.ts が、reads を受けないツールの集合と `TOOL_NAMES` の一致を確かめるため

### Implementation for User Story 1

- [x] T012 [US1] 127.0.0.1 の HTTP サーバ（空いているポートでの起動・フォームのページ・`/callback`・10 分の待機・停止）を plugins/pecot-workflow/cli/src/infra/app-callback-server.ts に実装する
- [x] T013 [P] [US1] conversions の呼び出しを plugins/pecot-workflow/cli/src/infra/app-conversion.ts に実装する。秘密鍵はプロセスのメモリだけで扱う
- [x] T014 [P] [US1] 登録の処理を plugins/pecot-workflow/cli/src/infra/repository-settings.ts に実装する。
  事前の確認（`GET /user/memberships/orgs/{org}` の `role`・gh のスコープ・`GET /orgs/{org}/actions/variables/PECOT_WORKFLOW_APP_CLIENT_ID` で組織の鍵の有無）、
  登録先の決定（`GET /orgs/{org}` の `plan.name` と `GET /repos/{owner}/{repo}` の `visibility`）、gh の実行（組織は `--org <組織> --repos <リポ>,...`、リポは `--repo <owner>/<repo>`。秘密鍵はどちらも標準入力で入力する）を含める
- [x] T015 [US1] MCP のツール `app_create` を plugins/pecot-workflow/cli/src/commands/app-create.ts に定義し、plugins/pecot-workflow/cli/src/commands/registry.ts に登録する。
  入力は `repos`（1 つ以上の同じ持ち主の `owner/repo`）・`owner_type`・`registration`・`name` にする。クライアントが URL モードを宣言していないときは、何も作成せずに `elicitation-unsupported` を返す。
  URL は、elicitation の URL モードの要求を持つ `input_required` の結果で提示し、クライアントの呼び直しで `/callback` の受け取りを待つ。plugins/pecot-workflow/.mcp.json の pecot-workflow のサーバに `timeout: 900000` を追加する（research の R2）。
  T007〜T011 のテストを通す
- [x] T016 [US1] build した pecot-workflow のサーバを MCP Inspector の `--cli` で起動し、`tools/list` に `app_create` があることと、持ち主の違う 2 つのリポを `repos` に渡すと App を作成せずに `invalid-repos` が返ることを確かめる（constitution の原則 II）。
  結果を PR の Verified に記載する
- [x] T017 [US1] pecot-workflow の minor の version plan を .nx/version-plans/ に作成する

**Checkpoint**: `app_create` だけで、App の作成と鍵の登録が完了する

---

## Phase 3: User Story 5 - 移行の準備 (Priority: P3)

**Goal**: `app_create` を含む pecot-workflow のリリースの後、雛形の変更の前に、このリポとテスト環境に新しい App と鍵を用意する。前の形の鍵は、この時点では削除しない

**Independent Test**: このリポと 2 つのテスト環境から、組織の `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_WORKFLOW_APP_PRIVATE_KEY` を読め、App がインストールされている

- [x] T018 [US5] 設定を入力済みの GitHub の作成画面のリンクから、App `pecot-workflow-pecotcraft` を作成する。App を `pecotcraft/pecot`・`pecotcraft/pecot-sandbox`・`pecotcraft/pecot-ci-sandbox` にインストールする
- [x] T019 [US5] 組織に variable `PECOT_WORKFLOW_APP_CLIENT_ID` と secret `PECOT_WORKFLOW_APP_PRIVATE_KEY` を登録し、公開先を T018 の 3 つのリポだけにする。`.claude/rules/github-apps.md` の決まりの 2 番と、「このリポ」・「テスト環境」の表に App を加える
- [x] T020 [US5] このリポでは、新しい鍵で App のトークンを発行し、App の権限とインストール先を確かめる。2 つのテスト環境では、github-ops の `workflow-doctor` を実行し、新しい鍵の名前があることを確かめる。結果を PR の Verified に記載する

**Checkpoint**: どのリポからも新しい鍵を読め、前の形の鍵も残っている

---

## Phase 4: User Story 2 - github-ops とボードの同期の認証 (Priority: P1)

**Goal**: github-ops とボードの同期の雛形が、同じ鍵 `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY` を読む

**Independent Test**: 検証用のリポで、github-ops の `project-fields`・`project-view`・`project-link`・`workflow-doctor` とボードの同期が成功する

### Tests for User Story 2

- [x] T021 [P] [US2] 雛形のテストを plugins/pecot-workflow/cli/tests/github-ops-workflow-template.test.ts と plugins/pecot-workflow/cli/tests/board-sync-workflow-template.test.ts で更新する。
  トークンの発行が `vars.PECOT_WORKFLOW_APP_CLIENT_ID` と `secrets.PECOT_WORKFLOW_APP_PRIVATE_KEY` を読み、`PECOT_AGENT_APP_` と `PECOT_BOARD_SYNC_APP_` を読まないこと、
  ボードの同期が `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` を受け付けることを確かめる
- [x] T022 [P] [US2] 雛形の要る設定のテストを libs/workflow-core/src/domain/tests/workflow-template.test.ts で更新する。github-ops は `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY`、ボードの同期は App の組か PAT の組を要ることを確かめる
- [x] T023 [P] [US2] actions/tests/templates.test.ts を更新し、4 つの雛形の先頭のコメントが 1 つの App の作成の手順と鍵の名前を記載し、廃止した自動処理（pecot-auto）に言及しないことを確かめる（FR-009）

### Implementation for User Story 2

- [x] T024 [US2] actions/templates/pecot-github-ops.yml と actions/templates/pecot-board-sync.yml のトークンの発行・`if` の条件・先頭のコメントを `PECOT_WORKFLOW_APP_*` に変更する
- [x] T025 [P] [US2] actions/templates/pecot-review.yml と actions/templates/pecot-handoff.yml の先頭のコメントの `PECOT_AGENT_APP_*` を `PECOT_WORKFLOW_APP_*` に変更する
- [x] T026 [US2] libs/workflow-core/src/domain/workflow-template.ts の `GITHUB_OPS_REQUIREMENTS` と `BOARD_SYNC_REQUIREMENTS` を `PECOT_WORKFLOW_APP_*` に変更する。
  plugins/pecot-workflow/interface/authored.yaml の `workflow_doctor` の項目で、雛形の要る設定を説明する文（`PECOT_AGENT_APP_*`・`PECOT_BOARD_SYNC_APP_*`）も `PECOT_WORKFLOW_APP_*` の形に変更する
- [x] T027 [US2] actions/scripts/sync-plugin-templates.ts で plugins/pecot-workflow/cli/templates/workflow/ の写しを作り直し、
  .github/workflows/ の写し（pecot-github-ops.yml・pecot-board-sync.yml・pecot-review.yml・pecot-handoff.yml）を雛形と同じ内容に更新する
- [x] T028 [US2] pecot-actions と pecot-workflow の major の version plan を .nx/version-plans/ に作成する。前の形の鍵を読まなくなることと、移行の手順を記載する
- [x] T029 [US2] sandbox-check スキルに従い、検証用のリポで変更後の雛形を実行し、github-ops の 4 つの操作とボードの同期が成功することを確かめる。App の作成からボードの同期の成功までの時間（SC-003）は、T046 と同じく対象外とした。evidence は PR の Verified に記載する

**Checkpoint**: 2 つの機能が 1 組の鍵で成功する

---

## Phase 5: User Story 3 - 権限の不足の通知 (Priority: P2)

**Goal**: `workflow_doctor` が、鍵の有無・権限の不足・前の形の鍵の名前を報告する

**Independent Test**: 権限を 1 つ外した App で `workflow_doctor` を実行し、不足した権限の名前と追加の手順が報告される

### Tests for User Story 3

- [x] T030 [US3] github-ops の `workflow-doctor` の操作が返すインストールの `permissions` を actions/interface/authored.yaml に記載し、
  `workflow_doctor` の権限と前の形の鍵の報告の項目を plugins/pecot-workflow/interface/authored.yaml に記載する
- [x] T031 [P] [US3] actions/tests/interface/github-ops/repository.test.ts に、`workflow-doctor` の操作が App の JWT で `GET /repos/{owner}/{repo}/installation` を実行し、応答の `permissions` を返すテストを追加する
- [x] T032 [P] [US3] plugins/pecot-workflow/cli/tests/interface/workflow-doctor.test.ts に、不足した権限の名前と、App の設定画面で権限を追加し、インストールで権限の変更の要求を承認する手順の報告、
  `PECOT_AGENT_APP_` か `PECOT_BOARD_SYNC_APP_` で始まる名前の報告のテストを追加する。
  `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` は報告しないことも確かめる。`PECOT_WORKFLOW_APP_*` がリポの鍵にも、公開先にリポを含む組織の鍵にも無いときは、組織の鍵の公開先にリポを足す手順と `app_create` を実行する手順を報告することを確かめる

### Implementation for User Story 3

- [x] T033 [US3] actions/src/commands/github-ops.ts の `readWorkflowSetup` に、インストールの `permissions` の取得を追加する。
  App の JWT に使う鍵を、actions/templates/pecot-github-ops.yml の `workflow-doctor` の手順で action の入力に追加する
- [x] T034 [US3] plugins/pecot-workflow/cli/src/commands/workflow.ts の `workflow_doctor` に、T005 の権限の比較、前の形の鍵の名前の報告、`PECOT_WORKFLOW_APP_*` が読めないときの手順の報告を追加する。前の形の名前と新しい名前の対応は data-model.md の「以前の名前」の表のとおりにする
- [x] T035 [US3] build した pecot-workflow のサーバを MCP Inspector の `--cli` で起動し、`workflow_doctor` を検証用のリポに対して呼んで、権限と鍵の項目が結果にあることを確かめる（constitution の原則 II）。結果を PR の Verified に記載する
- [x] T036 [US3] 不足した権限の報告は、Rule のシナリオと T032 のテストで確かめる。使い捨てのリポで App の権限を外す確かめ（SC-005）は、T046 と同じく対象外とした
- [x] T037 [US3] pecot-actions と pecot-workflow の minor の version plan を .nx/version-plans/ に作成する

**Checkpoint**: 権限の不足と前の形の鍵が、`workflow_doctor` で報告される

---

## Phase 6: User Story 4 - 導入の手順と決まりの更新 (Priority: P2)

**Goal**: 導入の手順・w-help・決まりの文書が、1 つの App の形で記載される

**Independent Test**: 配布物の雛形・スキル・w-help の文書で、`pecot-agent`・`pecot-board-sync` の App への言及が 0 件になる（SC-006）

- [x] T038 [US4] （外した）w-onboarding は #1268 で削除した。skill-writing スキルに従い、plugins/pecot-workflow/skills/w-onboarding/SKILL.md の App の作成と鍵の登録を、`app_create` の実行と `install_url` からのインストールの案内に変更する。
  組織に pecot の App と鍵があるときは、App のインストールと、鍵の公開先にリポを足す手順を案内する。利用者への質問は決定のカードだけにする
- [x] T039 [P] [US4] （外した）w-help は #1264 で削除した。
  plugins/pecot-workflow/skills/w-help/references/ の auth-config.md・board-sync-workflow.md・github-ops.md・commands.md・after-merge.md・review-workflow.md・handoff-workflow.md を、
  1 つの App と鍵 `PECOT_WORKFLOW_APP_*` の形に変更する
- [x] T040 [P] [US4] .claude/rules/github-apps.md の「配布するもの」の表を、利用者が作成する App 1 つの行に変更し、鍵の登録先を組織（例外はリポ）と記載する。
  決まりの 4 番と「使い捨てのリポ」の表を、spec の FR-014 のとおりに変更する。
  決まりの 1 番を、利用者に配布する App とこのリポだけが使う App を区別できる文に変更する。manifest に権限を追加する PR は version plan に追加した権限と利用者の手順を記載する、という決まりを追加する（research の R8）
- [x] T041 [P] [US4] .claude/rules/github-workflows.md と .claude/skills/sandbox-check/SKILL.md の `PECOT_BOARD_SYNC_APP_*`・`PECOT_AGENT_APP_*` を `PECOT_WORKFLOW_APP_*` に変更する。
  #1455 で変更済みで、#1107 の時点の一致は 0 件
- [x] T042 [US4] 配布物の雛形・plugins/pecot-workflow/skills/・libs/actions/interface/authored.yaml（公開サイトの pecot-actions-tools の参照の元）・plugins/pecot-workflow/interface/authored.yaml を検索する。
  `pecot-agent`・`PECOT_AGENT_APP_`・`PECOT_BOARD_SYNC_APP_` の一致が 0 件であることを確かめる。
  `pecot-board-sync` はボードの同期のワークフローの名前（`pecot-board-sync.yml` と `concurrency` の `group`）にも一致するので、一致した行を読み、App を指す行が 0 件であることを確かめる
  #1107 の検索の結果: `pecot-agent` の一致と、App の `pecot-board-sync` を指す行は 0 件。
  `PECOT_AGENT_APP_`・`PECOT_BOARD_SYNC_APP_` は、`pecot-github-ops.yml` の 3 つの写しの `workflow-doctor` の step と、plugins/pecot-workflow/interface/authored.yaml の `workflow_doctor` の要件に一致する。
  どれも、#1106 の `workflow_doctor` が前の名前の鍵を検出して移行の手順を利用者に報告するための行なので、削除しない

**Checkpoint**: 文書と決まりが 1 つの App の形になる

---

## Phase 7: User Story 5 - 古い App の削除と確かめ (Priority: P3)

**Goal**: 前の形の App と鍵が残っていないことを確かめ、作業の結果を記録する

**Independent Test**: `pecotcraft/pecot` と `pecotcraft/pecot-sandbox` の Actions から前の形の鍵を読めず、新しい App だけで github-ops とボードの同期が成功する

- [x] T043 [US5] .claude/rules/github-apps.md の「このリポ」と「テスト環境」の表から、前の形の App（agent・board-sync）の行を削除する。PR 1459 で完了した
- [x] T044 [US5] 前の形の App（`pecot-agent-sandbox`・`pecot-board-sync`）の登録を、利用者が GitHub の設定画面で削除する。
  2026-12-24 に、利用者から、削除済みという記憶であると回答があった。クラウドの環境からは組織の App の一覧を読めないので、この回答を記録にする
- [x] T045 [US5] 前の形の鍵（`PECOT_AGENT_APP_*`・`PECOT_BOARD_SYNC_APP_*`）が残っていないことを、`pecotcraft/pecot` と `pecotcraft/pecot-sandbox` の `workflow-doctor` で確かめる。
  鍵の削除は PR 1459 の時点で完了していた。`pecotcraft/pecot-sandbox` では `project-fields` の成功を、`pecotcraft/pecot` ではボードの同期の成功を確かめる
- [ ] T046 [US5] （対象外）quickstart.md の手順 1〜7 の、実物の App を作成する確認。
  作成画面の操作には利用者のログインが必要で、2026-12-24 に利用者が #1108 の対象から外した。
  `app_create` の鍵の登録と、無効な一時コードを送信したときのエラーは、#1560 のシステム統合テストで確かめる。
  次の項目は、実物の App では確かめない: SC-001・SC-003・SC-004・SC-005、manifest から作成した App の `actions_variables` の権限、Webhook の Active、App の名前の長さ、作成画面のリダイレクト
- [x] T047 [US5] plan の CUJ の 4 は、#1106 の evidence（PR 1447）で確かめる。新旧両方の鍵があるリポの結果は実物の GitHub、前の形の鍵だけのリポの結果は自動テストである。
  CUJ の 5 は、リポのファイルと `workflow-doctor` の run のログを検索する。`app_create` の出力と会話の記録は対象外とする

**Checkpoint**: 利用者が作成する App が 1 つになり、前の形の鍵が 2 つのリポの Actions に残っていない

---

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | `app_create` が Phase 1 の manifest の組み立てを使う |
| 3 | 2 | スタック不可 | 利用者の端末の Claude Code は、npm に公開した `@pecot/workflow-mcp` を npx で起動する（plugins/pecot-workflow/.mcp.json）。`app_create` を含む版をリリースしないと、端末で実行できない |
| 4 | 3 | スタック不可 | 雛形の変更は、このリポの .github/workflows/ の写しも変更する。Phase 3 でこのリポに新しい鍵を登録していないと、マージの後にボードの同期が止まる |
| 5 | 4 | スタック可 | Phase 4 で変更した雛形の `workflow-doctor` の手順で、App の鍵を action の入力に追加する。検証用のリポでは sandbox-check でブランチの雛形を実行できる |
| 5 | 1 | スタック可 | `workflow_doctor` が Phase 1 の権限の比較を使う |
| 6 | 5 | スタック可 | 文書に、Phase 5 の `workflow_doctor` の報告を記載する |
| 7 | 4 | スタック不可 | このリポの main の .github/workflows/ の写しが新しい鍵を読むようになるまで、前の形の鍵を削除できない |
| 7 | 6 | スタック可 | quickstart の CUJ が、Phase 6 の文書の手順をたどる |

### Within Each User Story

- テストを先に作成し、失敗を確かめてから実装する
- 定義書の項目を先に記載し、テストの `verifies` で参照する
- 外へ書き込む確かめは、検証用のリポで sandbox-check スキルに従って実行する

### Parallel Opportunities

- Phase 1 の T001・T002・T003 は、別のファイルのテストなので並行して作成できる
- Phase 2 の T007・T008・T011 は、別のファイルのテストなので並行して作成できる。T013・T014 は、別のファイルなので並行して実装できる
- Phase 6 の T039・T040・T041 は、別のファイルなので並行して変更できる

---

## Parallel Example: User Story 1

```text
Task: "state の照合と、一時コードの受け取りのテスト（plugins/pecot-workflow/cli/src/infra/tests/app-callback-server.test.ts）"
Task: "app_create のテスト（plugins/pecot-workflow/cli/tests/interface/app-create.test.ts）"
```

---

## Implementation Strategy

### MVP First

1. Phase 1 を完了する
2. Phase 2（User Story 1）を完了し、`app_create` だけで App の作成と鍵の登録ができることを確かめる
3. Phase 3 で両方のリポに新しい鍵を登録してから、Phase 4 で雛形を変更する

### Incremental Delivery

- Phase 2 のリリースで、利用者は `app_create` で App を作成できる。この時点の雛形は前の形の鍵を読む
- Phase 4 のリリースが破壊的変更になる。version plan に移行の手順を記載する
- Phase 4 と Phase 5 は同じリリースに含める。前の形の鍵を読まなくなるバージョンで、`workflow_doctor` が前の形の鍵の名前と移行の手順を報告する
