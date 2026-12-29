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
  - `report-lanes.json` の `shards` が n のテストスイートは、n 個の job に分かれる。名前の末尾に `(<i>/<n>)` が付く（例: `tests (pecot-visual:test-mcp (1/2))`）

# checkout の履歴

`fetch-depth: 0` の `actions/checkout` には、`filter: blob:none` を `fetch-depth` の直後に付ける。
全部のブランチを取ると、保管ブランチ `pages-store`（展開で数百 MB）まで入る。`filter` を付けると、blob は読むものだけをその場で取る。
`libs/ci/tests/test_workflow_checkouts.py` が、全 workflow でこれを固定する。

# workflow の一覧

- `ci.yml`: PR・merge queue で、変更が届いたテストスイートを devcontainer で検証する。`checks` の 4 つの job とテストスイートごとの `tests` を `ci-result` にまとめ、`version-plan` も動かす。レポートのテストスイートが結果を 1 件も出力しないとき、`tests` は失敗する
  - `checks` の job は、次の 4 つ
    - `checks (hooks)`: hook の stage（pre-commit・pre-push）を実行する
    - `checks (lint-<組>)`: 組の project の lint を実行する。組は `pecot-workflow`・`pecot-visual`・`others`
  - `pecot-visual:test-mcp` は 2 つの job に分ける。job は環境変数 `PECOT_TEST_SHARD` に `<i>/2` を渡し、`run-tests.sh` が実行するテストを選ぶ
    - 1 つ目は、カバレッジを測定するテストを実行する。2 つ目は、`cli/tests/e2e/` のテストを実行する
    - `shard-results` の job が、2 つの job の Allure の結果を 1 つの `allure-results-<slug>` にまとめる
      - 2 つの結果の artifact がそろっていないときは、まとめない。開発版のテストレポートが、そのテストスイートを main で実行し直す
  - tests の job は job 内に nx リモートキャッシュのサーバを持ち、同じ PR の前の run で成功したテストスイートの結果だけを取り込む
  - 同じリポの PR とマージキューの run は、成功したテストスイートの Allure の結果を `allure-results-<slug>`（30 日）に上げる。マージキューの lanes の job は、変更が届いたテストスイートと結果を持つ run を `lane-sources` に上げる。どちらも開発版のテストレポートの材料
  - workflow の env で `PECOT_REPORT_SITE_URL` に開発版の URL を渡す。PR とマージキューで nx のキャッシュの hash をそろえるため
  - ドキュメントサイトは作らない
  - `test-features-github`（`pecot-workflow`・`pecot-actions`・`ci`）と `pecot-tools:test-features-aws` は、外のテスト環境につなぐ。
    `lanes` の job がこの 4 つを `system-tests` の job の matrix に振り分ける。`id-token: write` の権限と鍵は、その job だけに付与する。
    `test-features-github` の 3 つはリポの App `pecot-ci-sandbox-writer` のトークン、`pecot-tools` は OIDC で引き受けたロールを使う
    - `pecot-actions:test-features-github` は、action と pecot-actions のワークフローの Scenario を実行する。`pecot-workflow:test-features-github` は、PR に画像を添付するツールと `app_create` の Scenario を実行する。
      `ci:test-features-github` は、ci の `@github` の Scenario だけを実行する
    - `test-features-github` の書き先は、job が `libs/ci/bin/sandbox-repo.sh create` で作成する一時的なリポにする。名前は `pecot-ci-tmp-<run の id>-<attempt>-<連番>`。
      リポの main には、`libs/ci/src/sandbox-repo/` と、PR のブランチのワークフローの写し 4 つを書き込む。ボードは 33 番を、すべての run が共有する。
      作成したリポとボードの番号は、環境変数 `PECOT_SANDBOX_REPOSITORY`・`PECOT_SANDBOX_PROJECT_NUMBER` で渡す
    - job は、同じリポで同時に実行できない Scenario のために、2 つ目のリポも作成する。2 つ目は `PECOT_SANDBOX_SECOND_REPOSITORY`・`PECOT_SANDBOX_SECOND_PROJECT_NUMBER` で渡す。
      対象の Scenario は `libs/scenario-runs/src/cucumber-github/parallel.ts` の `ALONE`。作成できなければ、1 つのリポで順に実行する
    - 同じ run の 3 つの job がリポの名前を重ねないよう、連番は `pecot-workflow` が 1・2、`pecot-actions` が 3・4、`ci` が 5・6 にする
    - job は、テストの後に `sandbox-sweep.sh` でボードのカードを片付け、`sandbox-repo.sh delete` でリポを削除する。
      Scenario が作成したボードは、`pecot-actions` の job だけが閉じる。ボードの一覧はリポで限定できないので、`pecot-workflow` と `ci` の job は `--keep-boards` を指定する。
      取り消された run が残したリポは、次の job が作成の前に `sandbox-repo.sh sweep` で削除する。削除するのは、名前の run が終了したリポだけにする
    - App のトークンは 1 時間で失効する。そのため、dev container の環境変数に App の鍵も設定し、scenario-runs が Scenario ごとにトークンを作成し直す。`sandbox-sweep.sh` の直前にも、トークンを作成し直す
    - この 4 つは `.feature` を nx の入力に含めない。`lanes` の job が `system-pickles.mjs` で、変わった Scenario を求め、1 つでもあれば matrix に追加する。job は `PECOT_TEST_FEATURES_SCENARIOS` で受け取り、その Scenario だけを実行する
    - nx が選んだときは、すべての Scenario を実行する
    - 一部の Scenario だけを実行した run は、artifact `lane-scenarios` を上げる。開発版のテストレポートは、前の結果にその結果を重ねる
    - `test-features-github` の job は、前の run の結果を取り込めたら、先に `PECOT_TEST_FEATURES_CACHE_ONLY=1` で実行する。nx が前の結果を使用したら、リポを作成しない
      - マージキューでは、PR と main のどちらも `.feature` の変更だけのとき、両方が Scenario を変更した `.feature` があれば実行する
    - 入力が同じ PR の前の run と同じなら、ほかのテストスイートと同じく、前の run の結果を使用する
    - fork の PR の run は secret を読めないので、`lanes` の job がこのテストスイートを matrix から除外し、警告を表示する
- `devcontainer-image.yml`: CI 用の devcontainer イメージを GHCR に載せる（`.claude/rules/devcontainer.md`）
- `release.yml`: 人が手で起動する。入力 `dry-run`（既定 `true`）では案だけを出す。本番は一時ブランチへ push してタグと Release を出し、その後で `main` を取り込んで push する
- `publish-npm.yml`: MCP サーバの tgz を npm へ publish する。初回の公開は `.claude/rules/npm-publish.md`
  - 正式版は、tag を渡した dispatch で Release の tgz を出す
  - 開発版は、main への push で変わったプラグインだけを devcontainer で作り、`@pecot/<name>-mcp` の dist-tag `next` で出す。どのプラグインも、脆弱性の確認（`libs/ci/bin/audit-mcp-dist.sh --dev`）の後に作る。開発版の確認は high 以上を警告にとどめ、本番のリリースだけが止まる
  - npm へ publish する `publish` と `publish-dev` の job は、Environment `npm-publish` を指定する。Environment は、main とリリースのタグの実行だけを通す
- `pages-build.yml`: ドキュメントサイトの 1 つの側（リリース版・開発版・PR 版）を devcontainer で作り、artifact に上げる。テストは動かさず、サイトは定義書と、`.feature` の Rule から作る各ページの要件の表を載せる
  - 手での起動は `side`（`release`・`dev`）を取り、main からだけ動く。release.yml の本番が land の後に `side=release` で起こす
  - 同じリポの PR では、開いたときと push のたびに PR 版を作る。fork の PR と `closed` では、何も作らずに終わる。`closed` は、pages-deploy に閉じた PR の掃除をさせるため
  - PR の起動は、サイトの材料（定義書・`libs/docs-site/docs/**`・ビルドの環境）を変える PR だけ。`paths` で絞る
- `pages-deploy.yml`: `pages-build.yml` と `test-report.yml` の完了で動き、run の出どころを API で確かめる。保管ブランチ `pages-store` のその側だけを差し替え、`pages-publish.yml` を呼び出して公開する
  - `test-report.yml` の run は、レポートを `<側>/test-report/` に置く。定義書を差し替えても、レポートは残る
  - `pages-store` へは専用の App（秘密鍵は environment `pages-store`）でだけ書く。手での起動は `pages-store` の最新の内容を公開し直す
  - job は verify・store・publish の 3 つ。store は待機中の run を残して 1 件ずつ保管する。publish は、待機中の run を新しい run に置き換える
  - 待機中に置き換わった run は `cancelled` で終わる。中身は後の publish が公開するので、失敗ではない
- `pages-publish.yml`: `pages-deploy.yml` の publish の job だけが呼び出す reusable workflow。`pages-store` の最新の内容を GitHub Pages に公開する
  - job は upload と deploy の 2 つ。deploy は、公開したすべての PR 版のコミットに commit status `pages / preview` を付ける
- `test-report.yml`: Allure Report を作り、artifact `test-report-<side>`（7 日）に上げる
  - main への push で開発版を作る。手での起動は `side`（`release`・`dev`）を取り、main からだけ動く。release.yml の本番が land の後に `side=release` で起こす
  - `side` の job が材料と matrix を決める。`tests` がテストスイートごとに dev container で動かし、結果を `allure-results-<slug>`（1 日）に上げる。`report` がレポートを作る
  - リリース版は、すべてのテストスイートを実行する。開発版は、`dev_sources.py` が ci の結果と前の開発版の `lane-latest`（90 日）からテストスイートを拾い、結果の無いテストスイートだけを実行する。実行するテストスイートが無ければ tests の job はスキップされる
  - テスト環境につなぐ `test-features-github`・`test-features-aws` は、`tests` の matrix に含めず、`system-tests` の job が実行する
    - step は `ci.yml` の `system-tests` の写し。テスト環境の名前に含める番号は、PR の番号の代わりに run の id にする。写しの差は `libs/ci/tests/test_report_system_tests_copy.py` が確かめる
    - main の run では、environment `ci-aws-reader` の job だけがテスト用の AWS のロールを引き受けられる。この job がその environment を使う
  - タグのコミットの表で `ci_only` が `true` のテストスイートは、実行せず、レポートに含めない
  - テストが落ちても run は成功で終わる。落ちるのは、結果を残さずに止まったテストスイートがあるときと、`allure generate` が失敗したとき
  - 履歴はリリース版だけで 10 件まで。S3 に置き、`history-get` が取り、`history-put` が戻す。この 2 つだけが environment `test-report-history` と OIDC で AWS に入る
  - pages-deploy が artifact を受けて公開する
- `codeql.yml`: CodeQL の解析（advanced setup）。リポの設定の default setup は止めておく
  - `actions/*/dist` を `paths-ignore` で外す。依存を同梱した生成物で、依存の既知の脆弱性は Dependabot が見る
- `dependabot-auto-merge.yml`: minor・patch の PR に auto-merge を入れる
- `dependabot-commit.yml`: Dependabot の PR に次の生成物を足し、同じブランチへ push する
  - version plan と playwright-deps の版を足し、`actions/<処理>/dist` を作り直す
  - runtime の override を、`pnpm-workspace.yaml` と lock へ書き写す（`sync-runtime-overrides`）
  - 写しの action の版を、配布する pecot-actions のワークフローとプラグインの写しへ書き写す（`sync-template-pins`）。Dependabot は写しだけを上げるからだ
  - `ci.yml` の action の版を、`libs/ci/src/sandbox-ops.yml` へ書き写す（`sync-template-pins`）
- `dependabot-prs.yml`: 人の判断を待つ dependabot の PR を Tracker 1 件にそろえる
- `security-alerts.yml`: main の security alert を Tracker 1 件にそろえる
- 上の 2 本は App の webhook と Scheduler で起動し、cron は補助
  - 変数 `PECOT_DEPENDABOT_PRS_APP_CLIENT_ID`・`PECOT_SECURITY_ALERTS_APP_CLIENT_ID` が空の間は動かない
- `pecot-board-sync.yml`: ボードの列と札を判定どおりに直す。`actions/workflows/pecot-board-sync.yml` の写しで、pecot の action だけ `./actions/<処理>` で呼ぶ
  - PR と Issue のイベントと、Scheduler（毎時）で起動する。変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が空で、`PECOT_BOARD_SYNC_USE_PAT` も `true` でない間は動かない
- `pecot-github-ops.yml`: 公式の MCP のツールで書き込めない GitHub の操作（`link-branch` など）を 1 つずつ実行する。pecot のスキルが `actions_run_trigger` で起動する
  - `actions/workflows/pecot-github-ops.yml` の写しで、pecot の action だけ `./actions/<処理>` で呼ぶ
- `pecot-review.yml`: PR を w-review スキルでレビューし、指摘を PR に投稿する。`actions/workflows/pecot-review.yml` の写しで、このリポだけの step が既定のブランチの `actions/` を `.pecot-actions` にチェックアウトする
  - pecot の action は `./.pecot-actions/actions/<処理>` で呼ぶ。PR の head の action を、書き込みの token で実行しないため。`actions/workflows/pecot-review.yml` との差は `libs/ci/tests/test_review_workflow_copy.py` が確かめる
- `pecot-handoff.yml`: マージされた PR の結果を、w-handoff スキルで Epic と後続の Issue にコメントとして投稿する。`actions/workflows/pecot-handoff.yml` の写し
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
