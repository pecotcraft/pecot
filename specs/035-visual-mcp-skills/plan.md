# Implementation Plan: pecot-visual のスキルを MCP サーバーから配信する

**Branch**: `claude/project-thread-vuu5gj/1615` | **Date**: 2026-12-25 | **Spec**: [spec.md](spec.md)

**Input**: `specs/035-visual-mcp-skills/spec.md`（clarify の承認済み）

## Summary

pecot-visual の MCP サーバーが、スキルの手順と、手順が参照するすべてのファイルを、MCP の標準の Resources と Skills Extension で配信する。公開するパッケージにもスキルを含める。
Resources を読めないクライアントのために、同じ URI で同じ内容を返すツール `skill_read` も追加する。
AWS Quick のデスクトップ版の利用者は、MCP サーバーを追加するだけでスキルを使用でき、サーバーを更新するとスキルも更新される。

フェーズは次の順に進める。

| Phase | 内容 | 要件 |
|---|---|---|
| 1 | Resources と Skills Extension での配信、`skill_read` の追加、パッケージへのスキルの追加、プラグインとの重複の防止、v-evidence の出力先の変更 | FR-001・FR-002・FR-003・FR-004・FR-008 |
| 2 | サブエージェント・フック・決定のカードが無くても実行できる手順への変更と、スキルの外のファイルの提供 | FR-005・FR-006・FR-007・FR-009 |
| 3 | 利用者向けの文書の作成と、AWS Quick のデスクトップ版での確認 | FR-010 |

Phase 1 だけで、サブエージェントとフックに依存しない v-evidence を、AWS Quick で使用できる。図とスライドは Phase 2 で使用できるようになる。
スキルが使用するファイルごとの扱いは [contracts/skill-resources.md](contracts/skill-resources.md) にある。

技術の決定と根拠は [research.md](research.md) にある。

## Technical Context

**Language/Version**: TypeScript（Node.js）。バージョンは既存の `cli/package.json` のとおり

**Primary Dependencies**: `@modelcontextprotocol/server` 2.4.0（`ext/skills/node` を含む）、zod 4。新しい依存は無い

**Storage**: なし。スキルのファイルを起動時に読み込む

**Testing**: vitest（コンポーネントテスト）、Cucumber.js（`.feature` のシナリオ）、bats（配布ツリー）、子の Claude Code（スキルの文書）

**Target Platform**: 利用者の端末でローカルに起動する MCP サーバー。クライアントは AWS Quick のデスクトップ版、Claude Code、ほかの MCP クライアント

**Project Type**: プラグインの monorepo（nx workspace）の `plugins/pecot-visual`

**Performance Goals**: 特に定めない。スキルは合計約 192 KB で、起動時に 1 回だけ読み込む

**Constraints**: 標準出力は JSON-RPC だけに使用する。スキルをほかの場所から取得しない（FR-004）

**Scale/Scope**: スキル 3 つ・ツール 1 つの追加・アイコンの名前 約 2,000 個

## Constitution Check

*GATE: Phase 0 の前に確認し、Phase 1 の設計の後に再度確認した。*

| 原則 | 判定 | 理由 |
|---|---|---|
| I. ライブラリ優先 | 合格 | 処理は `cli/src/` のモジュールに実装する |
| II. テキストのインタフェース | 合格 | MCP のツールで公開し、結果を JSON で返す |
| III. テストファーストのアプローチ | 合格 | Rule とシナリオは、各 Issue の計画で利用者と合意する。スキルの文書の変更は、子の Claude Code で確認する |
| IV. 標準準拠 | 合格 | ファイルは標準の Resources と Skills Extension で提供し、公式の SDK が応答する。`skill_read` は Resources と同じ URI と応答の形を使用し、独自の形式を定義しない |
| V. 品質の自動チェック | 合格 | 既存の lint とテストの対象に含まれる。`skills/` を読むテストの nx の入力に、`skills/` を追加する |
| VI. 層の分離 | 合格 | ファイルの読み込みは infra、ツールの入力と出力は mcp に実装する |
| VII. シンプルさ | 合格 | 新しい nx project は無い |
| VIII. 抽象化しない | 合格 | SDK の `SkillCatalog` を直接使用する |
| IX | 合格 | 原則の名前は「実物でテストする」。build したサーバーと実際のスキルのファイルで確認する。AWS Quick は、パッケージを公開した後に利用者が確認する |

特別採用（是正しない不適合）は無い。

## Project Structure

### Documentation (this feature)

```text
specs/035-visual-mcp-skills/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── skill-read.md
│   ├── skill-resources.md
│   └── skills-extension.md
└── tasks.md            # /speckit-tasks で作成する
```

### Source Code (repository root)

```text
plugins/pecot-visual/
├── .mcp.json                                 # PECOTV_SKILLS=off を設定する
├── agents/v-diagram-creator.md               # 作成の手順を references に移す
├── skills/
│   ├── v-drawio/
│   │   ├── SKILL.md                          # サブエージェントとカードが無いときの手順
│   │   └── references/
│   │       ├── diagram-creation.md           # 新規。図を作成する手順
│   │       ├── icons.md                      # 新規。アイコンの名前の一覧
│   │       ├── drawio-export.md              # アイコンの一覧の参照先を変更する
│   │       └── poster/swimlane-flow/DESIGN.md  # サンプルのパスを記載する
│   ├── v-evidence/SKILL.md                   # 出力先の決め方（Phase 1）
│   └── v-slidev/
│       ├── SKILL.md                          # サブエージェント・フック・カードが無いときの手順
│       └── references/
│           ├── implementation-guide.md       # v-drawio の参照の形を変更する
│           └── theme-declaration.md          # assets/slidev/THEME.md から移動する
├── cli/
│   ├── src/
│   │   ├── infra/_shared/plugin-root.ts      # THEME.md の新しい場所を返す
│   │   ├── infra/skills/catalog.ts           # 新規。スキルのカタログを読み込む
│   │   └── mcp/
│   │       ├── tools/skill.ts                # 新規。skill_read
│   │       ├── tools/index.ts                # 設定に応じて skill_read を追加する
│   │       ├── tool-names.ts                 # skill と read を追加する
│   │       ├── server.ts                     # カタログを attach する
│   │       └── serve.ts                      # 起動時にカタログを読み込む
│   └── bin/publish-mcp-dist.sh               # skills/ をパッケージに含める
├── features/                                 # Resources・Skills Extension・skill_read のシナリオ
├── interface/                                # ツールの定義書
└── project.json                              # nx の入力に skills/ を追加する
libs/interface-spec/docs/installation.rst     # AWS Quick への追加の手順（Phase 3）
```

**Structure Decision**: 既存の `plugins/pecot-visual` に追加する。スキルの原本は `skills/` の 1 か所のままにし、プラグインと MCP サーバーの両方がここから配信する。

## Complexity Tracking

記録する違反は無い。
