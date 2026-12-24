---
name: ci-repro
description: |
  PR の CI で失敗した job を、ローカルのテスト環境で再現し、失敗したテストを特定します。
  Use when a CI job of a pull request fails — checks (hooks), checks (lint-GROUP) or tests (PROJECT:TARGET) — to reproduce the same failure locally, find the failing test and re-run only that test.
  Do NOT use for checking how Claude Code itself behaves (use agent-cli-check) or for checks that write to the test repository (use sandbox-check).
when_to_use: "CI が落ちた、CI の失敗を再現したい、落ちたテストを特定したい、落ちたテストだけ再実行したい"
---

# CI の失敗のローカルでの再現

**失敗したテストスイートの特定→main の取得→再現→失敗したテストの再実行。**

PR の CI の job が失敗したときに使い、Step 4 で失敗したテストだけを再実行したら終わる。

## 手順

### Step 1: 失敗したテストスイートの特定

失敗した job の Summary と artifact（`ci-logs-<part>`・`ci-logs-tests-<slug>`）で、失敗したテストスイートとテストを特定する。

### Step 2: main の取得

`git fetch origin main` を実行する。CI は PR の merge commit で動き、範囲の base は origin/HEAD との merge-base で決まる。

### Step 3: 再現

失敗した job の種類に合わせて、次のコマンドで再現する。前にパスしたテストスイートが local-cache で成功に見えるのを防ぐため、`NX_SKIP_NX_CACHE=true` を付ける。
`pre-commit run` は staged でない変更を退避して index の内容で動くので、修正は `git add` してから実行し直す。

- 1 テストスイート。job 名の `<project>:<target>` をそのまま使うと、dependsOn と環境変数が CI と同じになる

  ```bash
  NX_SKIP_NX_CACHE=true PECOTV_E2E_CEILING_SCALE=3 pnpm exec nx run <project>:<target>
  ```

  - job 名の末尾に `(2/3)` のような番号があるテストスイートは、CI が複数の job に分けて実行している。同じ部分だけを実行するには、先頭に `PECOT_TEST_SHARD=2/3` を足す

- 変更が届いたテストスイートすべて

  ```bash
  NX_SKIP_NX_CACHE=true pre-commit run --hook-stage manual nx-affected-tests --from-ref origin/main --to-ref HEAD
  ```

- `checks (hooks)`。CI は version plan の確認を動かさないので、`SKIP` でそろえる

  ```bash
  pre-commit run --from-ref origin/main --to-ref HEAD
  SKIP=check-version-plan-required pre-commit run --hook-stage pre-push --from-ref origin/main --to-ref HEAD
  ```

- `checks (lint-<組>)`。`<組>` は job 名の `lint-` の後ろで、`pecot-workflow`・`pecot-visual`・`others` のどれかにする

  ```bash
  PECOT_NX_LINT_GROUP=<組> pre-commit run --hook-stage manual nx-affected-lint --from-ref origin/main --to-ref HEAD
  ```

### Step 4: 失敗したテストの再実行

特定できたら、そのテストだけを再実行する。`--scope=<scope>` は、target の `test-<scope>` と同じテストを実行する。

```bash
plugins/pecot-workflow/cli/bin/run-tests.sh --scope=<mcp|hooks|skills|release>
plugins/pecot-visual/cli/bin/run-tests.sh --scope=<mcp|assets|hooks|release|skills>
plugins/pecot-tools/cli/bin/run-tests.sh --scope=<mcp|release>
```

githooks と ci は `libs/ci/bin/run-pytest.sh <file>` で実行する。text-rules・workflow-core・interface-spec・nx-release には `run-tests.sh` が無いので、Step 3 の `nx run` を使う。
