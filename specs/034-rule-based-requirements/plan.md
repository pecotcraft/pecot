# Implementation Plan: 公開サイトの要件を、計画で合意した Rule だけから作成する

**Branch**: `claude/project-thread-gmstf8/1215` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

**Input**: `specs/034-rule-based-requirements/spec.md`（clarify の承認済み、ce79f15）

## Summary

公開サイトの要件を、定義書の振る舞いの項目から、`.feature` の Rule に付与した要件の識別子へ変更する。
最初に、このリポのテストレベルの定義を ISTQB CTFL v4.0.1 の 2.2.1 に沿って修正し、すべてのテストのテストレベルを改めて付与する（FR-017）。
その定義を前提に、テストレベルごとの決まり（FR-008〜FR-011）を、このリポの決まりと利用者に配布する pecot-workflow の手順に記載する。

サイトは次のように変わる。

- 要件のページは、要件の識別子のタグ（`@req-<番号>`）を付与した Rule だけを sphinx-needs の need にし、テストレポートの `?tags=` の絞り込みへリンクする
- 振る舞いの項目は、MCP ツールと Action ごとの Issue で Rule に変換し、変換の後に定義書と `verifies` から削除する。憲章 III は、この分解の PR で改正した
- ツールと Action のページは、振る舞いの項目と、定義書の summary・details を表示しない。サイト用に記載した文章と、入力と出力の表を表示する
- スキルごとに紹介のページを作成し、そのスキルの eval のシナリオがある要件へリンクする

技術の決定と根拠は [research.md](research.md) にある。

## Technical Context

**Language/Version**: TypeScript（Node.js 24）、Python 3（Sphinx の拡張）

**Primary Dependencies**: `@cucumber/gherkin` 42（`.feature` の解析）、Cucumber.js と `allure-cucumberjs` 3.15（シナリオの実行と結果）、Allure Report 3（`?tags=` の絞り込み）、Sphinx と sphinx-needs（サイト）

**Storage**: リポのファイル（`.feature`・`test-levels.txt`・サイト用の文章のファイル）と、テストレポートの出力に含める、要件ごとの結果の JSON

**Testing**: vitest（`libs/interface-spec`・`.githooks`）、pytest（`libs/interface-spec/docs/tests`）、Cucumber.js（Rule のシナリオ）

**Target Platform**: GitHub Pages の公開サイト、GitHub Actions（`pages-build.yml`・`test-report.yml`・`ci.yml`）

**Project Type**: プラグインの monorepo（nx workspace）

**Performance Goals**: サイトの作成の時間を、今の `interface-spec:docs` から大きく増やさない

**Constraints**: 振る舞いの項目と `verifies` は、Rule に変換した後に削除する（FR-006）。憲章 III はこの分解の PR で改正した（7.0.0）。eval の本数と実行の時機は #1209 の決まりのまま

**Scale/Scope**: 今ある Rule 19 件（配布物 7 件・`libs/` 12 件）・Rule の外のシナリオ 30 件・`test-levels.txt` の 273 行・利用者に配布するスキル 16 本・定義書 4 つ

## Constitution Check

*GATE: Phase 0 の前に確かめ、Phase 1 の設計の後に確かめ直した。*

| 原則 | 判定 | 理由 |
|---|---|---|
| I. ライブラリ優先 | 合格 | 要件の収集は `libs/interface-spec` のモジュールに実装する。Sphinx の拡張は収集の結果を読むだけ |
| II. テキストのインタフェース | 合格 | `interface-spec requirements` のコマンドが、要件の一覧を JSON で標準出力に返す |
| III. テストファーストのアプローチ | 理由を記録（7.0.0 で改正） | 各フェーズは、テストケースを先に作成し、不合格を確かめてから実装する。公開面の振る舞いを Rule に記載する決まりに改正した（research.md の R5）。変換するまでの間のずれは、下の Complexity Tracking に記載する |
| IV. 標準準拠 | 合格 | 要件の識別子は Gherkin のタグ、要件の表示は sphinx-needs の need、絞り込みは Allure の `?tags=`、テストレベルは ISTQB 2.2.1 に従う。独自の項目を作成しない |
| V. 品質の自動チェック | 合格 | 識別子の重複と、テストレベルの値は、hook（`check-features`・`check-test-levels`）で検出する |
| VI. 層の分離 | 合格 | `.feature` の読み込みは infra、要件の組み立ては domain に実装する |
| VII. シンプルさ | 合格 | 新しく作る nx project は無い |
| VIII. 抽象化しない | 合格 | Gherkin の解析は `@cucumber/gherkin` をそのまま呼び出す |
| IX. 実物でテストする | 合格 | システム統合テストを、外部のシステムの実物とつなぐテストに限る（research.md の R1） |

特別採用（是正しない不適合）は無い。憲章の改正は、III の再定義（利用者の承認を Rule のシナリオのテストケースに当てることを含む）と、各条の補足の本文への統合と、テストの用語の ISTQB への統一で、改正の理由と後方互換性の評価を Sync Impact Report に記載した。

## Project Structure

### Documentation (this feature)

```text
specs/034-rule-based-requirements/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── requirement-tag.md
│   ├── site-pages.md
│   └── test-level-rules.md
└── tasks.md            # /speckit.tasks で作成する
```

### Source Code (repository root)

```text
.specify/memory/constitution.md   # 憲章 III の改正（この分解の PR）
.claude/rules/
├── test-conventions.md        # テストレベルの定義とテストレベルごとの決まり
└── pages-site.md              # 要件のページ・スキルのページの作成の手順
.githooks/
├── pre-commit/check-features.mjs     # 要件の識別子の形と重複
└── scripts/test_report/              # 要件ごとの結果の JSON を記載する
libs/interface-spec/
├── src/domain/requirements.ts        # Rule から要件を組み立てる
├── src/infra/features.ts             # .feature を読む
├── src/cli.ts                        # requirements のコマンド
└── docs/
    ├── _ext/iface_defs.py            # 振る舞いの項目と summary・details を描かない
    ├── _ext/requirements.py          # 要件とスキルのページ
    └── text/<plugin>/<name>.rst      # サイト用の文章（ツール・Action・スキル）
plugins/*/interface/authored.yaml     # summary・details を削除する
plugins/*/test-levels.txt、*/test-levels.txt   # テストレベルの再付与
plugins/*/**/tests/features/*.feature、actions/**/*.feature   # 要件の識別子のタグ
plugins/pecot-workflow/
├── skills/w-help/references/plan-clarify.md  # テストレベルごとの決まり
├── skills/w-active/SKILL.md、skills/w-quick/SKILL.md  # 実装の途中の Rule の追加
├── agents/w-plan-reviewer.md                 # 決まりの点検
└── cli/templates/comment/plan.md             # テストレベルの説明
```

**Structure Decision**: 要件の収集は、定義書を扱う `libs/interface-spec` に足す。サイト用の文章はサイトの一部として `libs/interface-spec/docs/text/` に配置し、1 か所で管理する（FR-018）。

## Complexity Tracking

| 違反 | 必要な理由 | 採らなかった簡単な案 |
|---|---|---|
| III: 公開面の振る舞いの一部が、Rule ではなく定義書の振る舞いの項目に残る。Rule の外のシステムテストとシステム統合テストも、開発の道具の分を含めて残る | 振る舞いの項目と Rule の外のテストは、確かめる対象ごとの Issue の計画で利用者と Rule に合意してから変換する（FR-006・FR-019）。合意の前に Rule にすると、利用者と合意していない要件ができる。変換するまでの間、項目と `verifies` は削除しない。Phase 4 で `behaviors` を空にできるまでは、新しい MCP ツールと Action に項目が要る。その後は新しい項目を足さない | 振る舞いの項目 638 件と Rule の外のテストを、この Epic で一括して Rule に変換する案。利用者と合意しない Rule が要件になるため退けた |
