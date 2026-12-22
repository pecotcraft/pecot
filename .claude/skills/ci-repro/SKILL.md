---
name: ci-repro
description: PR の CI（checks (hooks)・checks (lint-<組>) や tests (<テストレベル> / <組>)）が落ちたとき、ローカルのテスト環境で同じ失敗を再現して落ちたテストを特定する手順。CI の失敗の調査・再現・再実行のときに使う。
---

# CI の失敗をローカルのテスト環境で再現する

1. 落ちた job の Summary と artifact（`ci-logs-<part>`・`ci-logs-tests-<slug>`）で、落ちたテストスイートとテストを特定する
2. `git fetch origin main` を打つ。CI は PR の merge commit で動き、範囲の base は origin/HEAD との merge-base で決まる
3. 再現する。`NX_SKIP_NX_CACHE=true` を付けないと、前に通ったテストスイートが local-cache で成功に見える
   - 1 テストスイート（job の Summary の `<project>:<target>` をそのまま使う。dependsOn と環境変数が CI と同じに付く）。`PECOT_TEST_LEVEL` には、job 名の先頭のテストレベルを指定する。CI の job は、そのテストレベルのテストだけを実行する

     ```
     NX_SKIP_NX_CACHE=true PECOTV_E2E_CEILING_SCALE=3 PECOT_TEST_LEVEL=<テストレベル> pnpm exec nx run <project>:<target>
     ```

   - 変更が届いたテストスイートすべて

     ```
     NX_SKIP_NX_CACHE=true pre-commit run --hook-stage manual nx-affected-tests --from-ref origin/main --to-ref HEAD
     ```

   - `checks (hooks)`（CI は version plan の確認を動かさないので `SKIP` でそろえる）

     ```
     pre-commit run --from-ref origin/main --to-ref HEAD
     SKIP=check-version-plan-required pre-commit run --hook-stage pre-push --from-ref origin/main --to-ref HEAD
     ```

   - `checks (lint-<組>)`（`<組>` は `pecot-workflow`・`pecot-visual`・`others`。`others` は、ほかのすべての project）

     ```
     PECOT_NX_LINT_GROUP=<組> pre-commit run --hook-stage manual nx-affected-lint --from-ref origin/main --to-ref HEAD
     ```

4. 特定できたら、そのテストだけを再実行する。`<scope>` はテストスイート名 `test-<scope>` に当たる

   ```
   plugins/pecot-workflow/cli/bin/run-tests.sh --scope=<py|cli|hooks|skills>
   plugins/pecot-visual/cli/bin/run-tests.sh --scope=<cli|slidev|hooks|release|skills>
   plugins/pecot-tools/cli/bin/run-tests.sh --scope=<cli|release>
   ```

   - githooks は `libs/ci/bin/run-pytest.sh <file>`。text-rules・workflow-core・interface-spec・nx-release には `run-tests.sh` が無いので、手順 3 の `nx run` を使う

`pre-commit run` は staged でない変更を退避して index の内容で動くので、直しは `git add` してから打ち直します。
