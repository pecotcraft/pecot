---

description: "pecot-visual のスキルを MCP サーバーから配信するタスクの一覧"
---

# Tasks: pecot-visual のスキルを MCP サーバーから配信する

**Input**: `specs/035-visual-mcp-skills/` の設計の文書

**Prerequisites**: plan.md・spec.md・research.md・data-model.md・contracts/・quickstart.md

**Tests**: 憲章の原則 III（テストファーストのアプローチ）に従い、実装の前にテストケースを作成し、不合格になることを確認する。
Rule とシナリオは、フェーズごとの Issue の計画で利用者と合意する。スキルの文書で変わる動作は、子の Claude Code を起動して確認する。

**Organization**: 1 つのフェーズを、1 つの Issue と 1 つの PR にする。
User Story 1・2・4 は、同じカタログと同じパッケージで実現するため、Phase 1 にまとめる。新しい nx project は無いため、Setup のフェーズは無い。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 並行して実行できる（別のファイルを変更し、未完了のタスクに依存しない）
- **[Story]**: タスクが属する User Story（US1〜US4）

## Path Conventions

タスクに記載するパスは、`plugins/pecot-visual/` からの相対パスにする。ほかのディレクトリのファイルは、リポジトリのルートからのパスと明記する。

---

## Phase 1: User Story 1・2・4 - スキルの配信 (Priority: P1)

**Goal**: MCP サーバーが、同じバージョンのスキルを、MCP の標準の Resources と Skills Extension、同じ内容を返すツール `skill_read` で配信する（FR-001〜FR-004・FR-008）

**Independent Test**: quickstart の 1・2・4 と、quickstart の 3 の v-evidence。プラグインを導入していない子の Claude Code が、`skill_read` で手順を読み、xlsx を作成する

### Tests for Phase 1

- [ ] T001 [P] [US4] `features/pecot-visual-skills.feature` に、Issue の計画で合意した Resources と Skills Extension の Rule とシナリオを記載し、step 定義を `features/steps/assert/skills.ts` に作成する。
  確認する値は contracts/skills-extension.md の表のとおりにする。`PECOTV_SKILLS=off` のときに、スキルの Resources・Skills Extension・`skill_read` のどれも提供しないシナリオを含める
- [ ] T002 [P] [US1] `features/skill_read.feature` に、Issue の計画で合意した `skill_read` の Rule とシナリオを記載する。
  `contents` が同じ URI の `resources/read` の結果と一致すること、存在しない URI のエラー、スキルのディレクトリの外を指す URI のエラーを含める（contracts/skill-read.md）
- [ ] T003 [P] [US2] `cli/tests/release/publish-mcp-dist.bats` に、配布ツリーの `skills/` が同じ commit の `plugins/pecot-visual/skills/` と一致することを確認するテストケースを追加する
- [ ] T004 [P] [US4] `cli/tests/plugin-manifests.test.ts` に、`.mcp.json` の `pecot-visual` サーバーの `env` が `PECOTV_SKILLS=off` であることを確認するテストケースを追加する
- [ ] T005 T001〜T004 のテストだけを実行し、不合格になることを確認する

### Implementation for Phase 1

- [ ] T006 [US4] `cli/src/infra/skills/catalog.ts` に、SDK の `nodeSkillFiles` と `SkillCatalog` で `skills/` を読み込む処理を作成する。起点は `resolvePluginRoot()` にする
- [ ] T007 [US4] `cli/src/mcp/serve.ts` と `cli/src/main.ts` で、起動時に T006 のカタログを 1 回だけ読み込む。`PECOTV_SKILLS` が `off` のときは読み込まない。
  読み込みに失敗したときは、理由を標準エラー出力に記載し、終了コード 1 で終了する
- [ ] T008 [US4] `cli/src/mcp/server.ts` で、接続の前にカタログの `attach` を呼び出す
- [ ] T009 [US1] `cli/src/mcp/tool-names.ts` に `skill` と `read` を追加し、`cli/src/mcp/tools/skill.ts` に `skill_read` を作成する。入力・出力・ツールの説明は contracts/skill-read.md のとおりにする。
  エラーの種類 `skill-resource-not-found` を `cli/src/domain/_shared/failure-kind.ts` に追加する
- [ ] T010 [US1] `cli/src/mcp/tools/index.ts` で、カタログがあるときだけ `skill_read` を追加する
- [ ] T011 [US1] `interface/authored.yaml` に `skill_read` の定義を追加し、`cli/bin/export-interface.ts` で `interface/generated.json` を更新する
- [ ] T012 [P] [US2] `cli/bin/publish-mcp-dist.sh` の `git archive` の対象に `plugins/pecot-visual/skills` を追加する
- [ ] T013 [P] [US4] `.mcp.json` の `pecot-visual` サーバーに、`env` の `PECOTV_SKILLS=off` を追加する
- [ ] T014 [P] [US1] `skills/v-evidence/SKILL.md` に、プロジェクトのディレクトリが無いときの出力先の決め方を追加する（contracts/skill-resources.md の「成果物の出力先」）
- [ ] T015 `project.json` で、`skills/` を読むテストと lint の target の `inputs` に `{projectRoot}/skills/**/*` を追加する
- [ ] T016 `.nx/version-plans/`（リポジトリのルートからのパス）に、pecot-visual の `minor` の version plan を追加する
- [ ] T017 T001〜T004 のテストを実行し、合格することを確認する。quickstart の 1・4 と、quickstart の 3 の v-evidence を実行し、コマンドと出力を PR に記載する

**Checkpoint**: 公開すると、AWS Quick のデスクトップ版の利用者が、MCP サーバーだけで v-evidence を使用できる

---

## Phase 2: User Story 3 - プラグインに依存しない手順 (Priority: P2)

**Goal**: サブエージェント・フック・決定のカード・プラグインのディレクトリが無いクライアントで、図とスライドを最後まで作成できる（FR-005〜FR-007・FR-009）

**Independent Test**: quickstart の 3 の v-drawio と v-slidev。プラグインを導入していない子の Claude Code が、図とスライドを作成する

### Tests for Phase 2

- [ ] T018 [US3] `cli/tests/ci/skill-resources.bats` に、contracts/skill-resources.md の「検査」の 3 つを確認するテストケースを作成する。
  `${CLAUDE_PLUGIN_ROOT}` が残っていないこと、参照する相対パスのファイルがスキルの中にあること（既存の `references-path-existence.bats` に無い分だけ）、`icons.md` の名前と `assets/drawio-icons/` のファイル名が一致することを確認する
- [ ] T019 [US3] T018 のテストだけを実行し、不合格になることを確認する

### Implementation for Phase 2

- [ ] T020 [US3] `agents/v-diagram-creator.md` の作成の手順を、`skills/v-drawio/references/diagram-creation.md` に移動する。
  エージェントの定義には、役割・報告の形式・このファイルを読む指示だけを記載する（research.md の R5）
- [ ] T021 [P] [US3] `skills/v-drawio/references/icons.md` に、アイコンの名前を分類ごとに記載する（research.md の R6）
- [ ] T022 [US3] `skills/v-drawio/references/drawio-export.md` と T020 のファイルの `ls` の指示を、`references/icons.md` を読む指示に変更する
- [ ] T023 [P] [US3] `skills/v-drawio/references/poster/swimlane-flow/DESIGN.md` の `ls` の代わりに、サンプルのファイルの相対パスを記載する
- [ ] T024 [US3] `skills/v-drawio/SKILL.md` に、次の 3 つを追加する
  - v-diagram-creator を起動できないときは、エージェント自身が `references/diagram-creation.md` の手順で図を作成する。infographic の案は 1 つにする
  - 決定のカードを表示するツールが無いときは、同じ質問と選択肢をメッセージに記載して、答えを待つ
  - プロジェクトのディレクトリが無いときの出力先の決め方
- [ ] T025 [US3] `skills/v-slidev/SKILL.md` と `skills/v-slidev/references/implementation-guide.md` に、次の 4 つを反映する
  - v-diagram-creator を起動できないときは、エージェント自身が v-drawio の `references/diagram-creation.md` の手順で図を作成する
  - v-drawio のファイルは、スキルの名前と、スキルの中の相対パスで参照する
  - プレビューの前に `slide_lint` を実行し、違反が無くなるまで修正する。`references/*.yaml` を編集したときは `file_validate` を実行する
  - 決定のカードを表示するツールが無いときは、同じ質問と選択肢をメッセージに記載して、答えを待つ
- [ ] T026 [US3] `assets/slidev/THEME.md` を `skills/v-slidev/references/theme-declaration.md` に移動し、`cli/src/infra/_shared/plugin-root.ts` の `themeGuidePath` を変更する。
  `cli/src/domain/slidev-theme/declaration.ts` が返すテーマの宣言のエラーに、URI `skill://v-slidev/references/theme-declaration.md` も記載し、`THEME.md` と書いたコメントも変更する。
  `THEME.md` を参照する `project.json`・`cli/bin/publish-mcp-dist.sh`・`cli/bin/finalize-dist.mjs`・テスト・`libs/ci/tests/test_nx_task_cache.py`（リポジトリのルートからのパス）も変更する
- [ ] T027 [US3] `.nx/version-plans/`（リポジトリのルートからのパス）に、pecot-visual の `minor` の version plan を追加する
- [ ] T028 [US3] T018 のテストを実行し、合格することを確認する。quickstart の 3 の v-drawio と v-slidev を実行し、コマンドと出力、作成した図とスライドの画像を PR に記載する。
  プラグインを導入した子の Claude Code でも、v-diagram-creator が図を作成することを確認する

**Checkpoint**: 公開すると、AWS Quick のデスクトップ版の利用者が、MCP サーバーだけで 3 つのスキルを使用できる

---

## Phase 3: User Story 1 - 利用者向けの文書と実機での確認 (Priority: P1)

**Goal**: 利用者が文書の手順だけで AWS Quick のデスクトップ版に MCP サーバーを追加でき、3 つのスキルで成果物を作成できる（FR-010・SC-001）

**Independent Test**: quickstart の 5。利用者が自分の端末で確認する

- [ ] T029 [US1] `libs/interface-spec/docs/installation.rst`（リポジトリのルートからのパス）に、AWS Quick のデスクトップ版に MCP サーバーを追加する手順を記載する。
  画面の操作は、AWS の公式文書の [Local connectors](https://docs.aws.amazon.com/quick/latest/userguide/local-connectors.html) と一致させる。
  手動で取り込んだスキルを削除する手順と、MCP サーバーを更新する手順も記載する
- [ ] T030 [US1] 利用者に、公開したパッケージで quickstart の 5 を実行するよう依頼する。research.md の「未確認の点」の 4 つの結果も確認し、PR に記載する
- [ ] T031 [US1] T030 の結果で `installation.rst` と異なる点があれば、文書を修正する。スキルやツールの不具合は、別の Issue に起票する

**Checkpoint**: 利用者のスキルの更新の作業が無くなる

---

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | プラグインの無いクライアントでの確認に、Phase 1 で追加する `skill_read` を使用する。Phase 1 のブランチで build したサーバーを起動すれば確認できる |
| 3 | 2 | スタック不可 | 利用者の端末での確認に、npm に公開したパッケージを使用する。パッケージは main からリリースするので、Phase 2 が main にマージされていないと、確認する版を公開できない |

Phase 3 の T030 は、Phase 2 のマージに加えて、pecot-visual のリリースが完了するまで実行できない。リリースは、利用者が `/release` で開始する。

### Within Each Phase

- テストケースを作成し、不合格になることを確認してから実装する
- Phase 1 は、T006・T007 のカタログを、T008〜T010 が使用する
- Phase 2 は、T020 のファイルを、T022・T024・T025 が参照する

### Parallel Opportunities

- Phase 1 の T001〜T004、T012〜T014
- Phase 2 の T021・T023

## Implementation Strategy

1. Phase 1 をマージしてリリースすると、v-evidence を AWS Quick で使用できる。最小の成果はここまでにする
2. Phase 2 をマージしてリリースすると、3 つのスキルをすべて使用できる
3. Phase 3 で、利用者が実機で確認し、文書を完成させる

Phase 1 だけを先にリリースするか、Phase 2 とまとめてリリースするかは、利用者がリリースのときに選ぶ。
