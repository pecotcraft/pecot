---

description: "pecot-visual のスキルを MCP サーバーから配信するタスクの一覧"
---

# Tasks: pecot-visual のスキルを MCP サーバーから配信する

**Input**: `specs/035-visual-mcp-skills/` の設計の文書

**Prerequisites**: plan.md・spec.md・research.md・data-model.md・contracts/・quickstart.md

**Tests**: 憲章の原則 III（テストファーストのアプローチ）に従い、実装の前にテストケースを作成し、不合格になることを確認する。
Rule とシナリオは、フェーズごとの Issue の計画で利用者と合意する。スキルの文書で変わる動作は、子の Claude Code を起動して確認する。

**Organization**: 1 つのフェーズを、1 つの Issue と 1 つの PR にする。
User Story 1・2・4 は、同じカタログと同じパッケージで実現するため、Phase 1 にまとめる。
User Story 3 は、変更するスキルごとに Phase 2 と Phase 3 に分割する。User Story 5 は v-drawio だけに関わるので、Phase 2 にまとめる。新しい nx project は無いため、Setup のフェーズは無い。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 並行して実行できる（別のファイルを変更し、未完了のタスクに依存しない）
- **[Story]**: タスクが属する User Story（US1〜US5）

## Path Conventions

タスクに記載するパスは、`plugins/pecot-visual/` からの相対パスにする。ほかのディレクトリのファイルは、リポジトリのルートからのパスと明記する。

---

## Phase 1: User Story 1・2・4 - スキルの配信 (Priority: P1)

**Goal**: MCP サーバーが、同じバージョンのスキルを、MCP の標準の Resources と Skills Extension、同じ内容を返すツール `skill_read` で配信する（FR-001〜FR-004・FR-008）

**Independent Test**: quickstart の 1・2・4 と、quickstart の 3 の v-evidence。プラグインを導入していない子の Claude Code が、`skill_read` で手順を読み、xlsx を作成する

### Tests for Phase 1

- [x] T001 [P] [US4] `features/pecot-visual-external-interface.feature` に、Issue の計画で合意した Resources と Skills Extension の Rule とシナリオを記載し、step 定義を `features/steps/assert/skill-files.ts` に作成する。
  確認する値は contracts/skills-extension.md の表のとおりにする。`PECOTV_SKILLS=off` のときに、スキルの Resources・Skills Extension・`skill_read` のどれも提供しないシナリオを含める
- [x] T002 [P] [US1] `features/skill_read.feature` に、Issue の計画で合意した `skill_read` の Rule とシナリオを記載する。
  `contents` が同じ URI の `resources/read` の結果と一致すること、存在しない URI のエラー、スキルのディレクトリの外を指す URI のエラーを含める（contracts/skill-read.md）
- [x] T003 [P] [US2] `libs/ci/features/ci-runtime-environment.feature`（リポジトリのルートからのパス）に、npm パッケージだけで起動したサーバーが、同じ commit の `plugins/pecot-visual/skills/` と一致するスキルを返すことを確認するシナリオを追加する
- [x] T004 [P] [US4] `cli/tests/plugin-manifests.test.ts` に、`.mcp.json` の `pecot-visual` サーバーの `env` が `PECOTV_SKILLS=off` であることを確認するテストケースを追加する
- [x] T005 T001〜T004 のテストだけを実行し、不合格になることを確認する

### Implementation for Phase 1

- [x] T006 [US4] `cli/src/infra/skills/catalog.ts` に、SDK の `nodeSkillFiles` と `SkillCatalog` で `skills/` を読み込む処理を作成する。起点は `resolvePluginRoot()` にする
- [x] T007 [US4] `cli/src/mcp/serve.ts` と `cli/src/main.ts` で、起動時に T006 のカタログを 1 回だけ読み込む。`PECOTV_SKILLS` が `off` のときは読み込まない。
  読み込みに失敗したときは、理由を標準エラー出力に記載し、終了コード 1 で終了する
- [x] T008 [US4] `cli/src/mcp/server.ts` で、`McpServer` の `extensions` にカタログを指定する
- [x] T009 [US1] `cli/src/mcp/tool-names.ts` に `skill` と `read` を追加し、`cli/src/mcp/tools/skill-read.ts` に `skill_read` を作成する。入力・出力・ツールの説明は contracts/skill-read.md のとおりにする。
  エラーの種類 `skill-resource-not-found` を `cli/src/domain/_shared/failure-kind.ts` に追加する
- [x] T010 [US1] `cli/src/mcp/tools/index.ts` で、カタログがあるときだけ `skill_read` を追加する
- [x] T011 [US1] `interface/authored.yaml` に `skill_read` の定義を追加し、`cli/bin/export-interface.ts` で `interface/generated.json` を更新する
- [x] T012 [P] [US2] `cli/bin/publish-mcp-dist.sh` の `git archive` の対象に `plugins/pecot-visual/skills` を追加する
- [x] T013 [P] [US4] `.mcp.json` の `pecot-visual` サーバーに、`env` の `PECOTV_SKILLS=off` を追加する
- [x] T014 [P] [US1] `skills/v-evidence/SKILL.md` に、プロジェクトのディレクトリが無いときの出力先の決め方を追加する（contracts/skill-resources.md の「成果物の出力先」）
- [x] T015 `project.json` で、`skills/` を読むテストと lint の target の `inputs` に `{projectRoot}/skills/**/*` を追加する
- [x] T016 `.nx/version-plans/`（リポジトリのルートからのパス）に、pecot-visual の `minor` の version plan を追加する
- [x] T017 T001〜T004 のテストを実行し、合格することを確認する。quickstart の 1・4 と、quickstart の 3 の v-evidence を実行し、コマンドと出力を PR に記載する

**Checkpoint**: 公開すると、AWS Quick のデスクトップ版の利用者が、MCP サーバーだけで v-evidence を使用できる

---

## Phase 2: User Story 3・5 - v-drawio の作り直し (Priority: P2)

**Goal**: エージェント自身が、サブエージェントを起動せずに、draw.io の現在の図形で図を作成できる（FR-005・FR-007・FR-011・FR-012・FR-013）

**Independent Test**: quickstart の 3 の v-drawio の 2 つ。プラグインを導入していない子の Claude Code が、図を作成する

### Tests for Phase 2

- [x] T018 [P] [US5] `features/drawio_search.feature` に、Issue の計画で合意した `drawio_search` の Rule とシナリオを記載する。確認する値は contracts/drawio-search.md のとおりにする
- [x] T019 [P] [US3] `features/v-drawio.feature` と `features/v-slidev.feature` の、v-diagram-creator の起動と 4 つの案を定めた Rule とシナリオを、Issue の計画で合意した文に変更する。シナリオの数は増やさない
- [x] T020 [P] [US3] `cli/tests/ci/skill-resources.bats` に、v-drawio のファイルに `${CLAUDE_PLUGIN_ROOT}` が無いことと、参照する相対パスのファイルがスキルの中にあることを確認するテストケースを作成する。
  既存の `references-path-existence.bats` が確認していない分だけを対象にする
- [x] T021 T018 と T020 のテストだけを実行し、不合格になることを確認する

### Implementation for Phase 2

- [x] T022 [US5] `cli/bin/generate-drawio-shapes.ts` に、指定したバージョンの draw.io のソースコードから AWS と Azure の図形を取り出す処理を作成する。
  実行した結果を `assets/drawio-shapes/` に保存し、同じディレクトリの `LICENSE` に、draw.io のライセンスの文と使用の条件を記載する（research.md の R6）
- [x] T023 [US5] `cli/src/infra/drawio/shape-index.ts` に一覧の読み込みを、`cli/src/domain/drawio/shape-search.ts` に検索を作成する
- [x] T024 [US5] `cli/src/mcp/tool-names.ts` に `search` を追加し、`cli/src/mcp/tools/drawio-search.ts` に `drawio_search` を作成して、`cli/src/mcp/tools/index.ts` に登録する
- [x] T025 [US5] `interface/authored.yaml` に `drawio_search` の定義を追加し、`cli/bin/export-interface.ts` で `interface/generated.json` を更新する。
  `cli/bin/publish-mcp-dist.sh` の `git archive` の対象に `assets/drawio-shapes` を追加する
- [x] T026 [US5] `skills/v-drawio/references/architecture/aws/DESIGN.md` から、サービスの一覧と、サービスと枠の色を削除し、`drawio_search` の結果の style を使用する指示にする。
  `architecture/azure/DESIGN.md` も同じ指示にし、`architecture/azure/ICONS.md` を削除する（research.md の R11）
- [x] T027 [US3] `skills/v-drawio/references/infographic/ja/DESIGN.md` と `en/DESIGN.md` を、`references/infographic/DESIGN.md` にまとめる。
  パスを参照する `assets/slidev/scripts/design-lint/tests/lint-design.test.ts` も変更する
- [x] T028 [US3] `skills/v-drawio/SKILL.md` を、エージェント自身が図を 1 つ作成する手順に作り直す（research.md の R5・R12・R13）
  - `drawio_create` と `drawio_export` の引数・失敗への対応・書体は、`references/drawio-export.md` だけに記載する
  - 「利用者に聞く」の節と、PNG の 2 回目の確認を削除する
  - プロジェクトのディレクトリが無いときの出力先の決め方を追加する（contracts/skill-resources.md の「成果物の出力先」）
  - `references/poster/swimlane-flow/DESIGN.md` の `ls` の代わりに、サンプルのファイルの相対パスを記載する
- [x] T029 [US3] `skills/v-slidev/SKILL.md` と `skills/v-slidev/references/implementation-guide.md` の図の作成を、エージェント自身が v-drawio スキルの手順で 1 つずつ作成する手順に変更する。v-drawio のファイルは、スキルの名前とスキルの中の相対パスで参照する
- [x] T030 [US3] `agents/v-diagram-creator.md` を削除する。次のファイルの v-diagram-creator の記載も変更する
  - `cli/src/domain/drawio/url.ts`、`assets/slidev/scripts/eslint/slidev-pages-lint/lib/rules/no-scaled-drawio.ts` の違反の案内
  - `cli/tests/ci/references-path-existence.bats`、`cli/tests/ci/text-violation-guidance.bats`
  - リポジトリのルートからのパスで、`plugins/pecot-workflow/cli/tests/hooks/src/agent-definitions.test.ts`、`libs/scenario-runs/src/domain/eval-case.ts`、
    `libs/ci/tests/representative-files.txt`、`libs/ci/tests/test_nx_affected_mapping.py`、`.githooks/tests/test_pre_commit_config_wiring.py`
- [x] T031 [US3] `.nx/version-plans/`（リポジトリのルートからのパス）に、pecot-visual の `major` の version plan を追加する。サブエージェント v-diagram-creator の削除と、4 つの案の廃止を記載する
- [x] T032 [US3] T018〜T020 のテストを実行し、合格することを確認する。quickstart の 3 の v-drawio の 2 つを実行し、コマンドと出力、作成した図の画像を PR に記載する。
  プラグインを導入した子の Claude Code でも、サブエージェントを起動せずに図を作成することを確認する

**Checkpoint**: 公開すると、AWS Quick のデスクトップ版の利用者が、MCP サーバーだけで v-evidence と v-drawio を使用できる

---

## Phase 3: User Story 3 - v-slidev と v-evidence の作り直し (Priority: P2)

**Goal**: フックと決定のカードが無いクライアントでも、スライドを最後まで作成できる。v-slidev と v-evidence の文書に、重複した説明と使用しない説明が無い（FR-006・FR-007・FR-009・FR-013）

**Independent Test**: quickstart の 3 の v-slidev と v-evidence。プラグインを導入していない子の Claude Code が、スライドと xlsx を作成する

### Tests for Phase 3

- [x] T033 [P] [US3] `cli/tests/ci/skill-resources.bats` の対象に、v-slidev と v-evidence のファイルを追加する
- [x] T034 [P] [US3] `features/evidence_create.feature` に、Issue の計画で合意した、出力先のディレクトリの作成の Rule とシナリオを記載する
- [x] T035 T033 と T034 のテストだけを実行し、不合格になることを確認する

### Implementation for Phase 3

- [x] T036 [US3] `assets/slidev/THEME.md` を `skills/v-slidev/references/theme-declaration.md` に移動し、`cli/src/infra/_shared/plugin-root.ts` の `themeGuidePath` を変更する。
  `cli/src/domain/slidev-theme/declaration.ts` が返すテーマの宣言のエラーに、URI `skill://v-slidev/references/theme-declaration.md` も記載し、`THEME.md` と書いたコメントも変更する。
  `THEME.md` を参照する `project.json`・`cli/bin/publish-mcp-dist.sh`・`cli/bin/finalize-dist.mjs`・テスト・`libs/ci/tests/test_nx_task_cache.py`（リポジトリのルートからのパス）も変更する
- [x] T037 [US3] `skills/v-slidev/SKILL.md` と `skills/v-slidev/references/implementation-guide.md` を作り直す（research.md の R7・R8・R12・R13）
  - プレビューと PPTX 変換の手順は `SKILL.md` だけに記載する
  - プレビューの前に `slide_lint` を実行し、違反が無くなるまで修正する。`references/*.yaml` を編集したときは `file_validate` を実行する
  - 「利用者に聞く」の節を短くし、決定のカードを表示するツールが無いときは、同じ質問と選択肢をメッセージに記載して、答えを待つことを追加する
- [x] T038 [US3] `cli/src/mcp/tools/evidence.ts` の `evidence_create` が `out_path` の親のディレクトリを作成するように変更する。`interface/authored.yaml` の定義も更新する
- [x] T039 [US3] `skills/v-evidence/SKILL.md` から `mkdir -p` の手順を削除し、`skills/v-evidence/references/evidence-spec.md` から使用しない説明を削除する（research.md の R13）
- [x] T040 [US3] `.nx/version-plans/`（リポジトリのルートからのパス）に、pecot-visual の `minor` の version plan を追加する
- [x] T041 [US3] T033 と T034 のテストを実行し、合格することを確認する。quickstart の 3 の v-slidev と v-evidence を実行し、コマンドと出力、作成したスライドと xlsx の画像を PR に記載する

**Checkpoint**: 公開すると、AWS Quick のデスクトップ版の利用者が、MCP サーバーだけで 3 つのスキルを使用できる

---

## Phase 4: User Story 1 - 利用者向けの文書と実機での確認 (Priority: P1)

**Goal**: 利用者が文書の手順だけで AWS Quick のデスクトップ版に MCP サーバーを追加でき、3 つのスキルで成果物を作成できる（FR-010・SC-001）

**Independent Test**: quickstart の 5。利用者が自分の端末で確認する

- [ ] T042 [US1] `libs/interface-spec/docs/installation.rst`（リポジトリのルートからのパス）に、AWS Quick のデスクトップ版に MCP サーバーを追加する手順を記載する。
  画面の操作は、AWS の公式文書の [Local connectors](https://docs.aws.amazon.com/quick/latest/userguide/local-connectors.html) と一致させる。
  手動で取り込んだスキルを削除する手順と、MCP サーバーを更新する手順も記載する
- [ ] T043 [US1] 利用者に、公開したパッケージで quickstart の 5 を実行するよう依頼する。research.md の「未確認の点」の 4 つの結果も確認し、PR に記載する
- [ ] T044 [US1] T043 の結果で `installation.rst` と異なる点があれば、文書を修正する。スキルやツールの不具合は、別の Issue に起票する

**Checkpoint**: 利用者のスキルの更新の作業が無くなる

---

## Dependencies & Execution Order

### Phase Dependencies

| Phase | 前提 | 種類 | 理由 |
|---|---|---|---|
| 2 | 1 | スタック可 | プラグインの無いクライアントでの確認に、Phase 1 で追加する `skill_read` を使用する。Phase 1 のブランチで build したサーバーを起動すれば確認できる |
| 3 | 2 | スタック可 | Phase 2 が、v-slidev の図の作成の手順と `skill-resources.bats` を変更する。Phase 2 のブランチの上で変更と確認ができる |
| 4 | 3 | スタック不可 | 利用者の端末での確認に、npm に公開したパッケージを使用する。パッケージは main からリリースするので、Phase 3 が main にマージされていないと、確認する版を公開できない |

Phase 4 の T043 は、Phase 3 のマージに加えて、pecot-visual のリリースが完了するまで実行できない。リリースは、利用者が `/release` で開始する。

### Within Each Phase

- テストケースを作成し、不合格になることを確認してから実装する
- Phase 1 は、T006・T007 のカタログを、T008〜T010 が使用する
- Phase 2 は、T022 の一覧を T023 が、T024 のツールを T026 と T028 が使用する。T030 は、T028 と T029 の後に実行する

### Parallel Opportunities

- Phase 1 の T001〜T004、T012〜T014
- Phase 2 の T018〜T020
- Phase 3 の T033・T034

## Implementation Strategy

1. Phase 1 をマージしてリリースすると、v-evidence を AWS Quick で使用できる。最小の成果はここまでにする
2. Phase 2 をマージしてリリースすると、v-drawio も使用できる
3. Phase 3 をマージしてリリースすると、3 つのスキルをすべて使用できる
4. Phase 4 で、利用者が実機で確認し、文書を完成させる

フェーズごとにリリースするか、まとめてリリースするかは、利用者がリリースのときに選ぶ。
