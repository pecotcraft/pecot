---
paths:
  - ".github/workflows/*.yml"
---

# GitHub Actions の workflow の step 名

step 名は英語で、Actions でよく使う形にする。Actions の画面と `gh run view` に出るので、何をする step かが名前だけで分かるようにする。

- 動詞で始める命令形にし、先頭だけ大文字にする。例: `Checkout`・`Set up Node.js`・`Install dependencies`・`Run checks`・`Upload logs`
- `uses:` だけの step にも `name:` を付ける。公式の Action は、その Action の README の呼び方に合わせる（`Checkout`・`Set up uv`・`Log in to GHCR`）
- 失敗の切り分けに使う step は、名前で区別できるようにする。例: 基盤の失敗は `Start dev container`、テストの失敗は `Run checks` に出る
- 必須チェックは `ci-result`・`version-plan` と、`codeql.yml` の `analyze (<言語>)` で、ruleset が参照するので job 名を変えない。
  CodeQL の解析を必須にするのは、merge queue が解析の結果を上げ終わる前にマージして一時ブランチを消すと、merge_group の run が落ちるため。`checks` は matrix で、チェックの名前は `checks (<part>)` になる
- tests は動的な matrix で、チェックの名前は `tests (<project>:<target>)` になる（例: `tests (pecot-workflow:test-mcp)`）。
  テストスイートの一覧は `lanes` の job が nx の task graph から作る。`system-tests` の job も、チェックの名前は同じ形にする
  - `report-lanes.json` の `shards` が n のテストスイートは、n 個の job に分かれる。名前の末尾に `(<i>/<n>)` が付く（例: `tests (pecot-visual:test-mcp (1/3))`）

# checkout の履歴

`fetch-depth: 0` の `actions/checkout` には、`filter: blob:none` を `fetch-depth` の直後に付ける。
全部のブランチを取ると、保管ブランチ `pages-store`（展開で数百 MB）まで入る。`filter` を付けると、blob は読むものだけをその場で取る。
`libs/ci/tests/test_workflow_checkouts.py` が、全 workflow でこれを固定する。

# workflow の一覧

- `ci.yml`: PR・merge queue で、変更が届いたテストスイートを devcontainer で検証する。`checks` の 4 つの job とテストスイートごとの `tests` を `ci-result` にまとめ、`version-plan` も動かす。レポートのテストスイートが結果を 1 件も出力しないとき、`tests` は失敗する（`ci_only` を除く）
  - `checks` の job は、次の 4 つ
    - `checks (hooks)`: hook の stage（pre-commit・pre-push）を実行する
    - `checks (lint-<組>)`: 組の project の lint を実行する。組は `pecot-workflow`・`pecot-visual`・`others`
  - `pecot-visual:test-mcp` は 3 つの job に分ける。job は環境変数 `PECOT_TEST_SHARD` に `<i>/3` を渡し、`run-tests.sh` が実行するテストを選ぶ
    - 1 つ目は、カバレッジを測定するテストを実行する。2 つ目と 3 つ目は、`cli/tests/e2e/` のテストを vitest の `--shard` で半分ずつ実行する
    - `shard-results` の job が、3 つの job の Allure の結果を 1 つの `allure-results-<slug>` にまとめる
      - 3 つの結果の artifact がそろっていないときは、まとめない。開発版のテストレポートが、そのテストスイートを main で実行し直す
  - tests の job は job 内に nx リモートキャッシュのサーバを持ち、同じ PR の前の run で成功したテストスイートの結果だけを取り込む
  - 同じリポの PR とマージキューの run は、成功したテストスイートの Allure の結果を `allure-results-<slug>`（30 日）に上げる。マージキューの lanes の job は、変更が届いたテストスイートと結果を持つ run を `lane-sources` に上げる。どちらも開発版のテストレポートの材料
  - workflow の env で `PECOT_REPORT_SITE_URL` に開発版の URL を渡す。PR とマージキューで nx のキャッシュの hash をそろえるため
  - 公開サイトは作らない
  - `pecot-workflow:test-features-github` と `pecot-tools:test-features-aws` は、外のテスト環境につなぐ。`lanes` の job がこの 2 つを `system-tests` の job の matrix に振り分ける。`id-token: write` の権限と鍵は、その job だけに付与する。
    `pecot-workflow` はリポの App `pecot-ci-sandbox-writer` のトークン、`pecot-tools` は OIDC で引き受けたロールを使う
    - `pecot-workflow:test-features-github` の書き先は、job が `libs/ci/bin/sandbox-repo.sh create` で作成する一時的なリポにする。名前は `pecot-ci-tmp-<run の id>-<attempt>-<連番>`。
      リポの main には、`libs/ci/src/sandbox-repo/` と、PR のブランチのワークフローの写し 4 つを書き込む。ボードは 33 番を、すべての run が共有する。
      作成したリポとボードの番号は、環境変数 `PECOT_SANDBOX_REPOSITORY`・`PECOT_SANDBOX_PROJECT_NUMBER` で渡す
    - job は、同じリポで同時に実行できない Scenario のために、2 つ目のリポも作成する。作成できなければ、1 つのリポで順に実行する
    - job は、テストの後に `sandbox-sweep.sh` でボードのカードを片付け、`sandbox-repo.sh delete` でリポを削除する。
      取り消された run が残したリポは、次の job が作成の前に `sandbox-repo.sh sweep` で削除する。削除するのは、名前の run が終了したリポだけにする
- `issue-surface-drift.yml`: GitHub の今のスキーマを Issue の機能の写しと比べ、差を Tracker 1 件に書き直してボードに載せる。差が無くなれば閉じる。
  Scheduler（毎時）だけが起こし、変数 `PECOT_ISSUE_SURFACE_DRIFT_APP_CLIENT_ID` が空の間は動かない
- `release.yml` の push は、リリースの App のトークンで行う
- `dependabot-commit.yml` の push と、`dependabot-auto-merge.yml` の auto-merge は、dependabot-update の App で行う
- 各ワークフローが使う App と鍵の名前は `.claude/rules/github-apps.md` の一覧で決める
- `sandbox-workflows-sync.yml`: `pecotcraft/pecot-sandbox` の main の写し 4 つと `sandbox-ops.yml` を、main の中身に更新する
  - main への push と、手での起動で動く。push は、写しの元・`libs/ci/src/sandbox-ops.yml`・スクリプトを変更するものだけ
  - トークンは App `pecot-ci-sandbox-writer` で作成し、`pecot-sandbox` の contents と workflows の書き込みだけに絞る。
    main には、ruleset `main` の bypass で直接書き込む
- テスト環境を比べる・片付ける `sandbox-ops.yml` は、`pecotcraft/pecot-sandbox` にある。元は `libs/ci/src/sandbox-ops.yml`。手順は `sandbox-check` スキル
