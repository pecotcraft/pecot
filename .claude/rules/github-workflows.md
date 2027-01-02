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
  テストスイートの一覧は `lanes` の job が nx の task graph から作る。`system-integration.yml` の `tests` と `system-tests` の job も、名前は同じ形にする

# checkout の履歴

`fetch-depth: 0` の `actions/checkout` には、`filter: blob:none` を `fetch-depth` の直後に付ける。
全部のブランチを取ると、保管ブランチ `pages-store`（展開で数百 MB）まで入る。`filter` を付けると、blob は読むものだけをその場で取る。
`tools/ci/tests/test_workflow_checkouts.py` が、全 workflow でこれを固定する。

# workflow の一覧

- `ci.yml`: PR・merge queue で、変更が届いたテストスイートのシステム統合テスト以外と、PR で追加したシステム統合テストを、devcontainer で検証する。
  `checks` の 4 つの job とテストスイートごとのテストの job を `ci-result` にまとめ、`version-plan` も動かす。レポートのテストスイートが結果を 1 件も出力しないとき、`tests` は失敗する
  - `checks` の job は、次の 4 つ
    - `checks (hooks)`: hook の stage（pre-commit・pre-push）を実行する
    - `checks (lint-<組>)`: 組の project の lint を実行する。組は `pecot-workflow`・`pecot-visual`・`others`
  - tests の job は job 内に nx リモートキャッシュのサーバを持ち、同じ PR の前の run で成功したテストスイートの結果だけを取り込む
  - 同じリポの PR とマージキューの run は、成功したテストスイートの Allure の結果を `allure-results-<slug>`（30 日）に上げる。マージキューの lanes の job は、変更が届いたテストスイートと結果を持つ run を `lane-sources` に上げる。どちらも開発版のテストレポートの材料
  - シナリオの結果の Cucumber Messages を、テストが失敗しても `cucumber-messages-<slug>`（30 日）にアップロードする。fork の PR の run も同じ。`system-integration.yml`・`test-report.yml` のテストの job も同じ step を持つ。ほかのツールで結果を読むための artifact で、サイトには掲載しない
  - ドキュメントサイトは作らない
  - 変更が届いたテストスイートの `PECOT_TEST_LEVELS` は `exclude-system-integration` にする。システム統合テストは、マージの後に `system-integration.yml` が実行する
    - 一部のテストだけがシステム統合テストのテストスイートでは、ほかのテストを実行する。システム統合テストだけのテストスイートは、一覧に含めない
    - テスト環境につなぐ target のシステムテストも、`tests` の job が実行する。鍵は渡さない
    - fork の PR の run では、`lanes` の job がテスト環境につなぐ target を一覧から除外し、警告を表示する
  - PR で追加したシステム統合テストは、通常のテストスイートとは別の job で実行する。判定と実行する時期は `.claude/rules/test-levels.md` にある
    - `lanes` の job は、`split-ci-lanes.mjs` で、追加したテストを 3 つの job の matrix に振り分ける。鍵の不要なテストは `tests`、GitHub に接続するテストは `system-tests`、AWS に接続するテストは `system-tests-aws` で実行する
    - `PECOT_TEST_LEVELS` は `only-system-integration` にする。実行するテストは、`PECOT_ADDED_TESTS` か `PECOT_TEST_FEATURES_SCENARIOS` で指定する
    - `system-tests` と `system-tests-aws` の step は、`system-integration.yml` の `system-tests` の写し。`tools/ci/tests/test_ci_system_tests_copy.py` が確かめる
    - `system-tests-aws` は、マージキューでだけ実行する。Environment `ci-aws-reader` と `id-token: write` は、この job だけに付与する
    - 結果は `allure-results-<slug>-added` にアップロードする。開発版のテストレポートの材料には含めない
  - `.feature` は、テスト環境につなぐ target の nx の入力に含めない。`lanes` の job が `system-pickles.mjs` で、変わった Scenario を求め、1 つでもあれば matrix に追加する。
    job は `PECOT_TEST_FEATURES_SCENARIOS` で受け取り、その Scenario だけを実行する。nx が選んだときは、すべての Scenario を実行する
    - 一部の Scenario だけを実行した run は、artifact `lane-scenarios` を上げる。開発版のテストレポートは、前の結果にその結果を重ねる
    - マージキューでは、PR と main のどちらも `.feature` の変更だけのとき、両方が Scenario を変更した `.feature` があれば実行する
- `system-integration.yml`: main への push で、変更が届いたテストスイートのシステム統合テストだけを実行する。`PECOT_TEST_LEVELS` は `only-system-integration` にする
  - 変更の範囲の base は、このワークフローの run が最後に成功した commit（`nrwl/nx-set-shas`）。失敗した run の変更は、次の run も確かめる
  - 同時に実行する run は 1 つで、実行中の run は取り消さない。待機中の run は新しい run に置き換わるが、base が前の成功の commit なので、間の変更も確かめる
  - job は `lanes`・`tests`・`system-tests`・`result` の 4 つ。`result` は、ci の `ci-result` と同じ `check-ci-result.sh` で、どれかの job が失敗すると失敗する
  - `lanes` の job は、テスト環境につなぐ 5 つの target を `system-tests` の matrix に、ほかを `tests` の matrix に振り分ける。5 つは `test-features-github`（`pecot-workflow`・`pecot-actions`・`ci`）と `test-features-aws`（`pecot-tools`・`ci`）
  - 結果は `allure-results-<slug>`（30 日）に、実行したテストスイートの名前は `lane-sources` にアップロードする。テストが失敗してもアップロードする。どちらも開発版のテストレポートの材料
  - `id-token: write` の権限と鍵は、`system-tests` の job だけに付与する。Environment は `ci-aws-reader`。
    この Environment の job だけがテスト用の AWS のロールを引き受けられる。この Environment は、main とマージキューの実行だけを許可する。
    `test-features-github` の 3 つはリポの App `pecot-ci-sandbox-writer` のトークンを使う。`test-features-aws` の 2 つは OIDC で引き受けたロールを使う
    - `pecot-actions:test-features-github` は、action と pecot-actions のワークフローの Scenario を実行する。`pecot-workflow:test-features-github` は、PR に画像を添付するツールと `app_create` の Scenario を実行する。
      `ci:test-features-github` は、ci の `@github` の Scenario だけを実行する
    - `ci:test-features-aws` は、ci の `@aws` の Scenario だけを実行する。Scenario ごとに、テスト用の AWS のアカウントに SQS のキューか CloudFormation のスタックを作成し、終了時に削除する
    - `test-features-github` の書き先は、job が `tools/ci/bin/sandbox-repo.sh create` で作成する一時的なリポにする。名前は `pecot-ci-tmp-<run の id>-<attempt>-<連番>`。
      リポの main には、`tools/ci/src/sandbox-repo/` と、main のワークフローの写し 4 つを書き込む。
      `ci.yml` の job では、main の代わりに、テスト対象の commit のワークフローと action を使用する。リポの variable には、`tools/ci/src/sandbox-repo-variables.json` の値を登録する。ボードは 33 番を、すべての run が共有する。
      作成したリポとボードの番号は、環境変数 `PECOT_SANDBOX_REPOSITORY`・`PECOT_SANDBOX_PROJECT_NUMBER` で渡す
    - テスト環境の名前に含める番号は、run の id にする
    - job は、同じリポで同時に実行できない Scenario のために、2 つ目のリポも作成する。2 つ目は `PECOT_SANDBOX_SECOND_REPOSITORY`・`PECOT_SANDBOX_SECOND_PROJECT_NUMBER` で渡す。
      対象は、`@sandbox-exclusive` のタグがある Scenario。作成できなければ、1 つのリポで順に実行する
    - 同じ run の 3 つの job がリポの名前を重ねないよう、連番は `pecot-workflow` が 1・2、`pecot-actions` が 3・4、`ci` が 5・6 にする
    - job は、テストの後に `sandbox-sweep.sh` でボードのカードを片付け、`sandbox-repo.sh delete` でリポを削除する。
      Scenario が作成したボードは、`pecot-actions` の job だけが閉じる。ボードの一覧はリポで限定できないので、`pecot-workflow` と `ci` の job は `--keep-boards` を指定する。
      取り消された run が残したリポは、次の job が作成の前に `sandbox-repo.sh sweep` で削除する。削除するのは、名前の run が終了したリポだけにする
    - App のトークンは 1 時間で失効する。そのため、dev container の環境変数に App の鍵も設定し、scenario-runs が Scenario ごとにトークンを作成し直す。`sandbox-sweep.sh` の直前にも、トークンを作成し直す
- `devcontainer-image.yml`: CI 用の devcontainer イメージを GHCR に載せる（`.claude/rules/devcontainer.md`）
- `release.yml`: 人が手で起動する。入力 `dry-run`（既定 `true`）では案だけを出す。本番は一時ブランチへ push してタグと Release を出し、その後で `main` を取り込んで push する
  - 本番は、main のシステム統合テストの最新の run（取り消された run は対象にしない）が失敗しているか、`sha` の commit を含む run が完了していないと、停止する。確認は `tools/ci/bin/check-main-system-integration.sh`。dry-run では確認しない
- `publish-npm.yml`: MCP サーバの tgz を npm へ publish する。初回の公開は `.claude/rules/npm-publish.md`
  - 正式版は、tag を渡した dispatch で Release の tgz を出す
  - 開発版は、main への push で変わったプラグインだけを devcontainer で作り、`@pecot/<name>-mcp` の dist-tag `next` で出す。どのプラグインも、脆弱性の確認（`tools/ci/bin/audit-mcp-dist.sh --dev`）の後に作る。開発版の確認は high 以上を警告にとどめ、本番のリリースだけが止まる
  - npm へ publish する `publish` と `publish-dev` の job は、Environment `npm-publish` を指定する。Environment は、main とリリースのタグの実行だけを通す
- `attach-mcp-tgz.yml`: リリースの失敗で tgz が無い Release に、タグの commit から作成した tgz を添付し、`publish-npm.yml` を起動する。人が手で、main から起動する
  - 脆弱性の確認（`tools/ci/bin/audit-mcp-dist.sh`）の後に tgz を作成する。high 以上の脆弱性があると、tgz を添付せずに失敗する
  - 起動する場面は、`release` スキルの `references/retry.md` にある
- `pages-build.yml`: ドキュメントサイトの 1 つの側（リリース版・開発版・PR 版）を devcontainer で作り、artifact に上げる。テストは動かさず、サイトは定義書と、`.feature` の Rule から作る各ページの要件の表を載せる
  - 手での起動は `side`（`release`・`dev`）を取り、main からだけ動く。release.yml の本番が land の後に `side=release` で起こす
  - 同じリポの PR では、開いたときと push のたびに PR 版を作る。fork の PR と `closed` では、何も作らずに終わる。`closed` は、pages-deploy に閉じた PR の掃除をさせるため
  - PR の起動は、サイトの材料（定義書・`tools/docs-site/docs/**`・ビルドの環境）を変える PR だけ。`paths` で絞る
- `pages-deploy.yml`: `pages-build.yml` と `test-report.yml` の完了で動き、run の出どころを API で確かめる。保管ブランチ `pages-store` のその側だけを差し替え、`pages-publish.yml` を呼び出して公開する
  - `test-report.yml` の run は、レポートを `<側>/test-report/` に置く。定義書を差し替えても、レポートは残る
  - `pages-store` へは専用の App（秘密鍵は environment `pages-store`）でだけ書く。手での起動は `pages-store` の最新の内容を公開し直す
  - job は verify・store・publish の 3 つ。store は待機中の run を残して 1 件ずつ保管する。publish は、待機中の run を新しい run に置き換える
  - 待機中に置き換わった run は `cancelled` で終わる。中身は後の publish が公開するので、失敗ではない
- `pages-publish.yml`: `pages-deploy.yml` の publish の job だけが呼び出す reusable workflow。`pages-store` の最新の内容を GitHub Pages に公開する
  - job は upload と deploy の 2 つ。deploy は、公開したすべての PR 版のコミットに commit status `pages / preview` を付ける
- `test-report.yml`: Allure Report を作り、artifact `test-report-<side>`（7 日）に上げる
  - main の `system-integration.yml` の完了（`workflow_run`）で、開発版のレポートを作成する。システム統合テストが失敗しても作成し、run が取り消されたときは作成しない
    - 完了した run の commit が main の先頭でないときも作成しない。先頭の commit の `system-integration.yml` の完了の後に作成する
    - checkout の `ref` に `workflow_run.head_sha` を使わない。CodeQL の `actions/cache-poisoning` の警告になる
  - 手での起動は `side`（`release`・`dev`）を取り、main からだけ動く。release.yml の本番が land の後に `side=release` で起こす
  - `side` の job が材料と matrix を決める。`tests` がテストスイートごとに dev container で動かし、結果を `allure-results-<slug>`（1 日）に上げる。`report` がレポートを作る
  - リリース版は、すべてのテストスイートを実行する。開発版は、結果の無いテストスイートだけを実行する。結果は、`dev_sources.py` が `ci.yml`・`system-integration.yml`・前の開発版の run（artifact `lane-latest`、90 日）から集める。実行するテストスイートが無ければ tests の job はスキップされる
  - テスト環境につなぐ `test-features-github`・`test-features-aws` は、`tests` の matrix に含めず、`system-tests` の job が実行する
    - 1 つのテストスイートの結果が、`ci.yml` と `system-integration.yml` の両方にあれば、テストレベルごとに新しい結果を採用する
    - step は `system-integration.yml` の `system-tests` の写し。写しの差は `tools/ci/tests/test_report_system_tests_copy.py` が確かめる
    - Environment は `ci-aws-reader`。この Environment の job だけがテスト用の AWS のロールを引き受けられる。この Environment は、main とマージキューの実行だけを許可する
  - タグのコミットの表で `ci_only` が `true` のテストスイートは、実行せず、レポートに含めない
  - テストが落ちても run は成功で終わる。落ちるのは、結果を残さずに止まったテストスイートがあるときと、`allure generate` が失敗したとき
  - 履歴はリリース版だけで 10 件まで。S3 に置き、`history-get` が取り、`history-put` が戻す。この 2 つだけが environment `test-report-history` と OIDC で AWS に入る
  - pages-deploy が artifact を受けて公開する
- `codeql.yml`: CodeQL の解析（advanced setup）。リポの設定の default setup は止めておく
  - `packages/pecot-actions/*/dist` を `paths-ignore` で外す。依存を同梱した生成物で、依存の既知の脆弱性は Dependabot が見る
- `dependabot-auto-merge.yml`: minor・patch の PR に auto-merge を入れる
- `dependabot-commit.yml`: Dependabot の PR に次の生成物を足し、同じブランチへ push する
  - version plan と playwright-deps の版を足し、`packages/pecot-actions/<処理>/dist` を作り直す
  - runtime の override を、`pnpm-workspace.yaml` と lock へ書き写す（`sync-runtime-overrides`）
  - 写しの action の版を、配布する pecot-actions のワークフローとプラグインの写しへ書き写す（`sync-template-pins`）。Dependabot は写しだけを上げるからだ
  - `sync-template-pins` が、`ci.yml` と `system-integration.yml` の action の版を書き写す。写し先は `tools/ci/src/sandbox-ops.yml`
- `dependabot-prs.yml`: 人の判断を待つ dependabot の PR を Tracker 1 件にそろえる
- `security-alerts.yml`: main の security alert を Tracker 1 件にそろえる
- 上の 2 本は App の webhook と Scheduler で起動し、cron は補助
  - 変数 `PECOT_DEPENDABOT_PRS_APP_CLIENT_ID`・`PECOT_SECURITY_ALERTS_APP_CLIENT_ID` が空の間は動かない
- `deploy-board-sync.yml`: ボードを同期する Lambda の変更を、main へのマージの後に、本番の AWS のスタック `pecot-board-sync` に反映する
  - main への push か、main を指定した手動の起動で動く。push は、Lambda のソース・テンプレート・デプロイのスクリプト・依存・このワークフローを変更するものだけ
  - 組織の variable `PECOT_BOARD_SYNC_DEPLOY_ROLE_ARN`・`PECOT_BOARD_SYNC_DEPLOY_ASSIGNEE` のどちらかが空の間は動かない
  - 更新に失敗すると、CloudFormation が関数のコードと設定を更新前に戻す。job `notify` が、失敗を 1 件の Issue で管理者に通知し、次の成功で Issue を閉じる
  - AWS のロールは、Environment `board-sync-deploy` の job だけが引き受けられる。この Environment は、main の実行だけを許可する
  - バケットとロールは、スタック `pecot-deploy-board-sync`（`tools/ci/templates/deploy-board-sync/template.yaml`）で作成する。このスタックと、権限境界のポリシーは、自動では更新しない
- `pecot-board-sync.yml`: ボードの列と札を判定どおりに直す。`packages/pecot-actions/workflows/pecot-board-sync.yml` の写しにする
  - 写しでは、pecot の action を `./packages/pecot-actions/<処理>` で呼ぶ
  - PR と Issue のイベントと、Scheduler（毎時）で起動する。変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が空で、`PECOT_BOARD_SYNC_USE_PAT` も `true` でない間は動かない
- `pecot-github-ops.yml`: 公式の MCP のツールで書き込めない GitHub の操作（`link-branch` など）を 1 つずつ実行する。pecot のスキルが `actions_run_trigger` で起動する
  - `packages/pecot-actions/workflows/pecot-github-ops.yml` の写しにする。写しでは、pecot の action を `./packages/pecot-actions/<処理>` で呼ぶ
- `pecot-review.yml`: PR を w-pr-review スキルでレビューし、指摘を PR に投稿する。`packages/pecot-actions/workflows/pecot-review.yml` の写しにする
  - このリポだけの step が、既定のブランチの `packages/pecot-actions/` を `.pecot-actions` にチェックアウトする
  - pecot の action は `./.pecot-actions/packages/pecot-actions/<処理>` で呼ぶ。PR の head の action を、書き込みの token で実行しないため。写しの元との差は `tools/ci/tests/test_review_workflow_copy.py` が確かめる
- `pecot-handoff.yml`: マージされた PR の結果を、w-handoff スキルで Epic と後続の Issue にコメントとして投稿する。`packages/pecot-actions/workflows/pecot-handoff.yml` の写し
- `issue-surface-drift.yml`: GitHub の今のスキーマを Issue の機能の写しと比べ、差を Tracker 1 件に書き直してボードに載せる。差が無くなれば閉じる。
  Scheduler（毎時）だけが起こし、変数 `PECOT_ISSUE_SURFACE_DRIFT_APP_CLIENT_ID` が空の間は動かない
- `release.yml` の push は、リリースの App のトークンで行う
- `dependabot-commit.yml` の push と、`dependabot-auto-merge.yml` の auto-merge は、dependabot-update の App で行う
- 各ワークフローが使う App と鍵の名前は `.claude/rules/github-apps.md` の一覧で決める
- `sandbox-workflows-sync.yml`: `pecotcraft/pecot-sandbox` の main の写し 4 つと `sandbox-ops.yml` を、main の中身に更新する
  - main への push と、手での起動で動く。push は、写しの元・`tools/ci/src/sandbox-ops.yml`・スクリプトを変更するものだけ
  - トークンは App `pecot-ci-sandbox-writer` で作成し、`pecot-sandbox` の contents と workflows の書き込みだけに絞る。
    main には、ruleset `main` の bypass で直接書き込む
- テスト環境を比べる・片付ける `sandbox-ops.yml` は、`pecotcraft/pecot-sandbox` にある。元は `tools/ci/src/sandbox-ops.yml`。手順は `sandbox-check` スキル
