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
テストスイートのコマンドには、CI と同じテストレベルの範囲を実行するため、`PECOT_TEST_LEVELS=exclude-system-integration` も付ける。main の `system-integration.yml` の job を再現するときは、値を `only-system-integration` にする。
job 名に `(追加したシステム統合テスト)` があるときも、値を `only-system-integration` にする。job のログの `env` にある `PECOT_ADDED_TESTS` か `PECOT_TEST_FEATURES_SCENARIOS` の値も、同じ名前の環境変数に設定する。
`pre-commit run` は staged でない変更を退避して index の内容で動くので、修正は `git add` してから実行し直す。

- 1 テストスイート。job 名の `<project>:<target>` をそのまま使うと、dependsOn と環境変数が CI と同じになる

  ```bash
  PECOT_TEST_LEVELS=exclude-system-integration NX_SKIP_NX_CACHE=true pnpm exec nx run <project>:<target>
  ```

- 変更が届いたテストスイートすべて

  ```bash
  PECOT_TEST_LEVELS=exclude-system-integration NX_SKIP_NX_CACHE=true pre-commit run --hook-stage manual nx-affected-tests --from-ref origin/main --to-ref HEAD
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

修正を確認するときは、Step 1 で特定したテストだけを再実行する。テストスイートの全量は、push の後に CI が実行する。
失敗したテストの種類に合わせて、次のコマンドを実行する。

- vitest のテスト。`vitest.config.*` があるディレクトリで実行する。MCP サーバを提供するプラグインでは `plugins/<プラグイン>/cli`、ほかの project では project の直下にある
  - pecot-workflow のテストは、先にリポジトリのルートで `pnpm exec nx run workflow-core:build` を実行する

  ```bash
  pnpm exec vitest run <テストのファイル> -t "<テストの名前>"
  ```

- pytest のテスト（githooks と ci）。リポジトリのルートで実行する

  ```bash
  tools/ci/bin/run-pytest.sh <テストのファイル>::<テストの関数の名前>
  ```

- bats のテスト。リポジトリのルートで、失敗したテストのファイルを 1 つ指定する

  ```bash
  BATS_LIB_PATH="$PWD/tools/ci/src/test_report/bats:$PWD/node_modules" node_modules/.bin/bats <テストのファイル>
  ```

- `.feature` の Scenario。target が `test-features` のときは、Scenario の名前を指定する。Cucumber.js は、名前を正規表現として読む

  ```bash
  pnpm exec nx run <project>:test-features -- --name "<Scenario の名前>"
  ```

  - target が `test-features-github` か `test-features-aws` のときは、`.feature` のファイルと `Scenario:` の行の番号を指定する。ci の `@github` と `@aws` の無い Scenario は、`ci:test-features` で実行する

    ```bash
    pnpm exec nx run <project>:<target> -- <.feature のファイル>:<行>
    ```
