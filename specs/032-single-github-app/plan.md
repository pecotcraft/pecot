# Implementation Plan: 利用者が作成する GitHub App を 1 つにする

**Branch**: `claude/project-thread-aw1so0/1078` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: `specs/032-single-github-app/spec.md`

## Summary

pecot-workflow に、manifest から GitHub App を作成するツール `app_create` を追加します。利用者は、端末で実行する Claude Code のセッションで `app_create` を実行し、提示された URL を開いて「Create GitHub App」を押します。
ツールは一時コードを localhost で受け取って交換し、Client ID と秘密鍵を gh で組織の variable と secret に登録します。公開先は使うリポにします。組織に登録できないリポ（GitHub Free の組織の private のリポ、個人のアカウントのリポ）だけ、リポに登録します。
github-ops とボードの同期の雛形は、鍵 `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY` を読むよう変更します。
`workflow_doctor` は、鍵の有無・権限の不足・前の形の鍵の名前を報告します。
最後に、このリポと 2 つのテスト環境の App を、1 つの App `pecot-workflow-pecotcraft` に移行します。`app_create` の実物の作成画面での確認は、使い捨てのリポで実行します。

## Technical Context

**Language/Version**: TypeScript（Node.js 24）。pecot-workflow の `cli/` と `actions/` の既存の構成に従う

**Primary Dependencies**: `@modelcontextprotocol/server`（MCP のサーバと elicitation。pecot-workflow が使っている版）、Node の `node:http`（localhost の HTTP サーバ）、gh（利用者の端末で secret と variable を登録する）。新しい npm の依存は追加しない

**Storage**: なし。秘密鍵はツールのプロセスのメモリだけで扱い、ファイルに保存しない

**Testing**: vitest。モックは HTTP と外部プロセス（gh）の境界だけに使い、manifest の組み立て・state の照合・権限の比較は実際の値でテストする（原則 IX）。公開面の振る舞いは `plugins/pecot-workflow/interface/` の定義書に項目として記載し、テストの `verifies` で ID を参照する

**Target Platform**: 利用者の端末（macOS・Linux・Windows）で実行する Claude Code。GitHub Actions のランナー（`actions/`）。`app_create` は GitHub Copilot CLI を対象外とし、elicitation の URL モードを宣言しないクライアントでは止まる（research の R10）

**Project Type**: Claude Code のプラグインの MCP サーバと、GitHub Actions の action と雛形

**Performance Goals**: 作成画面を開いてから鍵の登録までを 1 分以内に完了する（SC-003 の 10 分の内訳）

**Constraints**: 一時コードの有効期限は 1 時間。ツールの待ち時間の上限は 10 分。秘密鍵をモデルとの会話・ログ・ファイルに含めない

**Scale/Scope**: 変更する nx project は pecot-workflow・pecot-actions・workflow-core の 3 つ。新しい nx project は追加しない

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 原則 | 判定 | 理由 |
|---|---|---|
| I. ライブラリ優先 | 合格 | manifest の組み立てと権限の比較は `libs/workflow-core/src/domain/` のモジュールに記述し、MCP のツールの定義には、そのモジュールの呼び出しだけを記述する |
| II. テキストのインタフェース | 合格 | MCP のツールで公開し、CLI のコマンドを追加しない。clarify の「端末の CLI」は、端末で実行する MCP のツールとして実装する（research の R1）。`app_create` と `workflow_doctor` は、build したサーバを MCP Inspector の `--cli` で起動して呼ぶ（tasks の T016・T035） |
| III. テストファースト | 合格 | フェーズごとに、テストを先に作成し、失敗を確かめてから実装する。定義書の項目と `verifies` を記載する |
| IV. 標準準拠 | 合格 | URL の提示に MCP の elicitation の URL モードを使う。Claude Code の対応は 2026-12-08 に確かめた（R2）。App の作成は GitHub の manifest の流れに従う（R3） |
| V. 品質の自動チェック | 合格 | 既存の lint・knip・型の検査の対象に含まれる |
| VI. 層の分離 | 合格 | localhost の HTTP サーバと gh の実行はインフラ層、manifest と権限の比較はドメイン層に記述する |
| VII. シンプルさ | 合格 | 新しい nx project を追加しない |
| VIII. 抽象化しない | 合格 | MCP の SDK と gh を直接使う |
| IX. 統合テスト | 不適合 | `app_create` で実物の App を作成する確認を、#1108 で対象から外した。理由は Complexity Tracking に記載する |

## Project Structure

### Documentation (this feature)

```text
specs/032-single-github-app/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── app-create.md
└── tasks.md
```

### Source Code (repository root)

```text
plugins/pecot-workflow/
├── cli/
│   ├── src/
│   │   ├── commands/            # app_create の MCP のツールの定義、workflow_doctor の報告の追加
│   │   └── infra/               # localhost の HTTP サーバ、state の照合、conversions の呼び出し、gh の実行
│   ├── templates/
│   │   ├── app/manifest.json    # 配布する manifest（新規）
│   │   └── workflow/            # actions/templates の写し
│   └── tests/
│       └── parity/              # tools.ts の TOOL_NAMES・シナリオ・golden に app_create を追加
├── interface/authored.yaml      # app_create と workflow_doctor の項目
├── .mcp.json                    # pecot-workflow のサーバの timeout
└── skills/
    ├── w-onboarding/SKILL.md
    └── w-help/references/       # auth-config.md・board-sync-workflow.md・github-ops.md など

libs/workflow-core/src/domain/
├── app-manifest.ts              # manifest の組み立て、権限の比較（新規）
└── workflow-template.ts         # 雛形の要る設定を PECOT_WORKFLOW_APP_* に変更

actions/
├── templates/                   # pecot-github-ops.yml・pecot-board-sync.yml・pecot-review.yml・pecot-handoff.yml
├── interface/authored.yaml      # workflow-doctor の操作の結果にインストールの権限を追加
└── src/commands/github-ops.ts   # workflow-doctor の操作がインストールの権限を返す

.claude/rules/github-apps.md     # 配布するもの・決まりの 1 番・このリポ・テスト環境の表
```

**Structure Decision**: pecot-workflow の `cli/`・`libs/workflow-core`・`actions/` の既存の構成に追加します。ドメインの処理は、既存の雛形の処理と同じ `libs/workflow-core/src/domain/` に記述します。
manifest はそれを読む `app_create` と `workflow_doctor` がある pecot-workflow に含め、雛形の写しと同じ `cli/templates/` の下に配置します。

## 実装の順序

| 順 | 内容 | 主な FR |
|---|---|---|
| 1 | manifest と、manifest と雛形の権限の一致のテスト | FR-001・FR-002 |
| 2 | `app_create` | FR-003〜FR-006 |
| 3 | このリポと 2 つのテスト環境に、新しい App `pecot-workflow-pecotcraft` と鍵を用意する。鍵は組織に 1 組だけ登録する | FR-015 |
| 4 | 4 つの雛形を `PECOT_WORKFLOW_APP_*` に変更する | FR-007〜FR-009 |
| 5 | `workflow_doctor` と github-ops の `workflow-doctor` の操作 | FR-010・FR-011 |
| 6 | 文書。w-onboarding・w-help・`.claude/rules/github-apps.md`・公開サイトの参照 | FR-012〜FR-014・FR-016 |
| 7 | 前の形の App と鍵の削除と、CUJ | FR-015、SC-001〜SC-006 |

Claude Code の elicitation の URL モードへの対応・ツールの打ち切りまでの時間・conversions の応答の項目は、2026-12-08 に確かめた（research の R2・R3）。

順 4 の雛形の変更は前の形の鍵を読まなくなる破壊的変更です。`pecot-actions` と `pecot-workflow` の major のバージョンを更新します。

## CUJ

使い捨てのリポ `pecotcraft/cuj-<Issue番号>-<乱数>` とボード pecot sandbox で、sandbox-check のスキルに従って確かめます。App の名前は `pecot-workflow-cuj-<Issue番号>-<乱数>` にします。

1. 利用者の端末の Claude Code のセッションで `app_create` を実行し、作成画面を開いて App を作成する。鍵が登録され、利用者が値を手で入力・コピーしていないことを確認する（SC-001・SC-002）。作成画面を開いてから鍵の登録までの時間を記録する
2. 作成した App を使い捨てのリポにインストールし、github-ops の `project-fields`・`project-view`・`project-link`・`workflow-doctor` と、ボードの同期を実行する。どの操作の結果も成功であることを確認する（User Story 2）。
   App のインストールからボードの同期の成功までの時間を記録し、1 の時間との合計が 10 分以内であることを確認する（SC-003）
3. 使い捨てのリポの App の設定画面で権限を 1 つずつ削除し、`workflow_doctor` が不足した権限を報告することを確認する（SC-005）
4. 前の形の鍵を登録したリポで `workflow_doctor` を実行し、移行の手順が報告されることを確認する（FR-011）
5. ツールの出力・Claude Code の会話の記録・Actions のログを検索し、秘密鍵が含まれていないことを確認する（SC-004）

evidence は PR の Verified とコメントに記載します。

## Complexity Tracking

| 原則 | 必要な理由 | 簡単な代替案を採用しない理由 |
|---|---|---|
| IX. 統合テスト | App の作成画面は、GitHub にログインした利用者だけが操作できる。2026-12-24 に、利用者が #1108 の決定のカードで「実物での確認を外す」を選んだ。`app_create` で実物の App を作成する確認は無い。#1560 のシステム統合テストは、鍵の登録と、無効な一時コードを送信したときのエラーだけを確かめる | 使い捨てのリポで利用者が画面を 1 回操作する方法は、確認のための操作を利用者に依頼しない方針に合わない |
