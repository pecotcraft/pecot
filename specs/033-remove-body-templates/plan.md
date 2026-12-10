# Implementation Plan: 本文の照合をなくし、利用者のテンプレートを読み込む

**Branch**: `claude/project-thread-o3z1ut/1152` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: `specs/033-remove-body-templates/spec.md`

## Summary

`issue_check`・`issue_comment_check`・`pr_check` から、本文をテンプレートと照合する処理と、テンプレートを指定しない Issue の 2 つの決まり（`freeform-footer`・`freeform-title`）を削除します。
照合にだけ使う引数 `template`・`template_text`・`screenshot` も削除し、pecot の雛形の frontmatter からも `template`・`screenshot` の鍵を削除します。雛形の本文と冒頭のコメントは変更しません。
本文を作成するスキルの手順に、利用者のリポの GitHub の Issue・PR のテンプレートを探して読み込む手順を追加します。選び方は w-help の references の 1 か所に記載し、各スキルはそこへリンクします。
利用者のテンプレートが無いときは、今までどおりに本文を作成します。w-quick・w-breakdown の Issue は、今までと同じ雛形を使わない短い本文のままにします（research の R4）。

## Technical Context

**Language/Version**: TypeScript（Node.js 24）。pecot-workflow の `cli/` と `libs/workflow-core` の既存の構成に従う

**Primary Dependencies**: 既存の `@modelcontextprotocol/server` と zod。新しい依存は追加しない

**Storage**: なし

**Testing**: vitest（チェックのツールの単体テストと、定義書の項目の `verifies`）。利用者のテンプレートを読み込む振る舞いは、エージェントの振る舞いのため、`plugins/pecot-workflow/cli/tests/features/` の `@eval` の Scenario に記述する

**Target Platform**: 利用者のリポで動く Claude Code のプラグイン

**Project Type**: Claude Code のプラグインのスキルと MCP サーバ

**Performance Goals**: なし

**Constraints**: 引数の削除は MCP のツールの入力の互換性を失うため、pecot-workflow の major のバージョンを上げる

**Scale/Scope**: 変更する nx project は pecot-workflow・workflow-core・pecot-actions の 3 つ。pecot-actions は workflow-core を同梱する `actions/*/dist` の build し直しだけ。新しい nx project は追加しない

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原則 | 判定 | 理由 |
|---|---|---|
| I. ライブラリ優先 | 合格 | 処理を削除するだけで、新しい処理を追加しない。テンプレートの選び方はスキルの手順で、コードを追加しない（R2） |
| II. テキストのインタフェース | 合格 | 3 つのツールの入力から引数を削除し、build したサーバを MCP Inspector の `--cli` で起動して呼ぶ |
| III. テストファースト | 合格 | 照合のエラーが返らないことを確かめるテストと、利用者のテンプレートを読み込む `@eval` の Scenario を先に作成し、失敗を確かめてから実装する |
| IV. 標準準拠 | 合格 | 利用者のテンプレートの場所・Issue フォームの形・`type` の項目は GitHub Docs に従う（R1・R3）。GitHub の機能と重なる独自の仕組みの表（`.claude/rules/github-feature-overlaps.md`）の、pecot の雛形の行の理由を、利用者のテンプレートが無いときの既定に書き換える |
| V. 品質の自動チェック | 合格 | 使われなくなった export とファイルは knip が止めるため、削除する |
| VI. 層の分離 | 合格 | 層の構成を変えない |
| VII. シンプルさ | 合格 | 新しい nx project とツールを追加しない |
| VIII. 抽象化しない | 合格 | 包む層を追加しない |
| IX. 統合を先にするテスト | 合格 | 利用者のテンプレートを置いた clone で、w-pr・w-quick を eval で動かす |

## Project Structure

### Documentation (this feature)

```text
specs/033-remove-body-templates/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── check-tools.md
└── tasks.md
```

### Source Code (repository root)

```text
libs/workflow-core/src/
├── domain/template-violations.ts        # 削除
├── domain/sections.ts                   # 照合の関数を削除。maskCodeAndComments など照合以外で使うものは残す
├── infra/template-sections.ts           # 削除
└── commands-shared/                     # issue-shared.ts・hint-catalog.ts から照合の参照を削除

plugins/pecot-workflow/
├── cli/src/commands/
│   ├── issue-check.ts                   # 照合・freeform・template の引数を削除
│   ├── issue-comment-check.ts           # 照合・template の引数を削除
│   └── pr.ts                            # 照合・screenshot・empty-closes・template の引数を削除
├── cli/templates/{issue,comment,pr}/    # frontmatter の template・screenshot の鍵だけを削除
├── cli/tests/
│   ├── interface/                       # 照合のテストを削除し、エラーが返らないテストを追加
│   ├── skills/template-rules.test.ts    # 雛形の「例:」を照合で確かめる部分を削除
│   └── features/                        # w-pr・w-quick に利用者のテンプレートの @eval の Scenario を追加
├── interface/authored.yaml              # 照合と freeform の項目、引数の説明を削除
├── hooks/lib/core/mcp-guidance.sh       # gh pr create の案内から照合の言及を削除
└── skills/
    ├── w-help/references/               # 利用者のテンプレートの探し方と選び方を追加。github-write.md の手順を更新
    └── w-active・w-backlog・w-breakdown・w-issueize・w-pr・w-quick・w-ready  # 選び方へのリンクと、freeform の規則の削除

actions/*/dist/index.js                 # workflow-core を同梱するため build し直す

.claude/rules/github-feature-overlaps.md # pecot の雛形の行の理由を更新
```

**Structure Decision**: 既存の pecot-workflow と workflow-core の中で、照合の処理を削除し、スキルの手順を追加します。新しいモジュールは追加しません。

## 実装の順

1. 照合の廃止（US1）: 3 つのチェックのツールから照合・freeform・引数を削除し、定義書・テスト・hook の案内・雛形の frontmatter を合わせる
2. 利用者のテンプレートの読み込み（US2・US3）: w-help の references に探し方と選び方を追加し、本文を作成するスキルからリンクする。w-pr・w-quick に `@eval` の Scenario を追加する
3. 決まりの更新: `.claude/rules/github-feature-overlaps.md` と CLAUDE.md の `pecot-template://` の記述を、照合を前提にしない文に直す

1 と 2 は独立していますが、2 の Scenario は 1 の後でないと pr_check・issue_check が利用者のテンプレートの本文を止めるため、1 を先にします。

## PR 1147 との関係

PR 1147（#1140）は計画の雛形の h2 の照合と `validateNoFold` を追加します。どちらを先にマージしても、後の PR でその照合を削除します。
PR 1147 は eval の step「流す先に手元のディレクトリを使う」も削除するため、2 で追加する Scenario はこの step を使いません。

## Complexity Tracking

違反はありません。
