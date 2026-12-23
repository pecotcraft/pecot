---
paths:
  - "plugins/pecot-workflow/interface/github-issue-surface.json"
  - "plugins/pecot-workflow/interface/issue-coverage.yaml"
  - "plugins/pecot-workflow/cli/tests/issue-coverage.test.ts"
  - ".github/workflows/issue-surface-drift.yml"
---

# GitHub の Issue の機能の写しと担保の一覧

pecot が GitHub の Issue の機能をどこまで扱うかを、次の 2 つのファイルで記録します。GitHub が機能を足したときに、扱いの決まっていない項目を PR の CI で見つけるためです。

| ファイル | 中身 |
|:---|:---|
| `plugins/pecot-workflow/interface/github-issue-surface.json` | 写し。公開スキーマ（GraphQL の SDL）と REST の OpenAPI から、Issue の機能に関わる項目の `id` を抜いた一覧と、取った URL・日時・REST の版 |
| `plugins/pecot-workflow/interface/issue-coverage.yaml` | 担保の一覧。写しの各項目を、`supported`（扱う）か `excluded`（外す）にする |

写しに入る項目と `id` の形は次のとおりです。

| 項目 | `id` の形 |
|:---|:---|
| `CreateIssueInput`・`UpdateIssueInput`・`ProjectV2FieldValue` の項目 | `graphql:<型>.<項目>` |
| `ProjectV2FieldType`・`ProjectV2CustomFieldType`・`IssueFieldDataType` の値 | `graphql:enum:<型>.<値>` |
| Issue を対象にする mutation。`input` の項目のうち、`@possibleTypes` の `concreteTypes` が `["Issue"]` だけのものを持つ mutation | `graphql:mutation:<名前>` |
| REST の Issue の作成（`POST /repos/{owner}/{repo}/issues`）の本文の項目 | `rest:POST /repos/{owner}/{repo}/issues#<項目>` |

担保の一覧の各項目は、`id`・`status` と、`status` に応じた次の鍵を 1 つ持ちます。

| `status` | 鍵 | 書くもの |
|:---|:---|:---|
| `supported` | `handler` | 値を書く `libs/workflow-core/src/domain/attributes.ts` の `ATTRIBUTE_HANDLERS` の鍵 |
| `supported` | `tool` | 属性でなく、ツールが書く項目（題・本文・状態・parent・blocked_by など）の MCP のツール名 |
| `excluded` | `reason` | 外す理由。preview・GitHub が計算する・pecot の流れの外 など |

## 写しを作り直す

写しの REST の版は、pecot の action が REST へ送る版と同じにします。版は `libs/workflow-core/src/infra/github/client.ts` の `DEFAULT_API_VERSION` です。`--api-version` を省くと、その版になります。

```bash
pnpm --dir libs/actions exec tsx bin/issue-surface-extract.ts --out ../../plugins/pecot-workflow/interface/github-issue-surface.json
```

PR の CI は写しだけを読み、GitHub には取りに行きません。

## 定期の確かめ

`.github/workflows/issue-surface-drift.yml` が、GitHub の今のスキーマを写しと比べます。`libs/ci/src/board-sync/` の Lambda の Scheduler が、毎時 dispatch します。

差は、pecot の action の tracker-sync が立てる Tracker と同じ形の Tracker 1 件にまとめます。ラベルは `issue-surface` で、題は `[Tracker] GitHub issue surface — <立てた日>` です。
本文には、`list-begin`・`list-end` の間に、見ている先（`## Source`）と、増えた項目（`## Added`）・消えた項目（`## Removed`）の `id` だけを並べます。

| 差 | 開いた Tracker | 動き |
|:---|:---|:---|
| 無い | 無い | 何もしない |
| ある | 無い | Tracker を作り、ボードの Backlog に載せる |
| ある | ある | 一覧を書き直す。一覧が同じなら書かない |
| 無い | ある | 一覧を `none` に書き直し、Tracker を閉じる |

Tracker ができたら、「写しを作り直す」の手順で写しを作り直し、「カバレッジのテストが落ちたとき」の表で担保の一覧を直します。その PR がマージされると、次の実行で Tracker が閉じます。

比べは、pecot の action の tracker-sync（`source: issue-surface`、入力 `surface-file` に写しのパス）が行います。
結果だけを見るときは、公式の MCP の `actions_run_trigger`（`run_workflow`）で `issue-surface-drift.yml` を起動します。`inputs` は `{"dry-run":"true"}` にします。
`get_job_logs` で読むログに、書き込まずに予定の操作（`dry-run: would create …` など）が出ます。直した tracker-sync を確かめるときは、`ref` に作業ブランチを渡します。
比べと Tracker の扱いの振る舞いは、`libs/actions/tests/interface/tracker-sync-issue-surface.test.ts` が持ちます。

## カバレッジのテストが落ちたとき

`plugins/pecot-workflow/cli/tests/issue-coverage.test.ts` が、写しと担保の一覧を照らします。落ちたときは、メッセージの `id` ごとに次のように直します。

| メッセージ | 直し方 |
|:---|:---|
| `not in issue-coverage.yaml` | 担保の一覧に足します。扱うなら `handler` か `tool` を、外すなら `reason` を書きます。扱うのに受け持つ処理が無ければ、`ATTRIBUTE_HANDLERS` の kind かツールを作ってから足します |
| `not in github-issue-surface.json` | GitHub が項目を消しています。担保の一覧から外し、その項目を扱う処理が残っていれば直します |
| `supported needs exactly one of handler or tool` | `handler` と `tool` のどちらか 1 つだけを書きます |
| `handler ... is not in ATTRIBUTE_HANDLERS`・`tool ... is not an MCP tool of TOOLS` | 名前を直すか、消えた処理の代わりを書きます |
| `excluded needs a reason` | 外す理由を書きます |
| `excluded must not have handler or tool` | 外す項目から `handler`・`tool` を消します。扱うなら `status` を `supported` にします |
| `supported must not have a reason` | 扱う項目から `reason` を消します。外すなら `status` を `excluded` にします |
| `listed more than once` | 重なった項目を 1 つにします |
