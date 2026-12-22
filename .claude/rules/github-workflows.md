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
- tests は動的な matrix で、テストレベルと project の組ごとに job を 1 つ作成する。チェックの名前は `tests (<テストレベル> / <組>)` になる（例: `tests (system / pecot-visual)`）
  - 組は `pecot-workflow`・`pecot-visual`・`githooks`・`ci` と、ほかの project をまとめた `others`。コンポーネントテストは、すべての project で 1 つの job `tests (component)` にする
  - job の一覧は、`lanes` の job が作成する。変更が届いたテストスイートは、nx の task graph から求める。`libs/ci/src/test_report/jobs.py` が、`report-lanes.json` の `levels` でテストスイートを job に分ける
  - `system-tests` の job も、チェックの名前は同じ形にする。末尾には、読む鍵の種類が付く（例: `tests (system-integration / pecot-workflow / sandbox)`）

# checkout の履歴

`fetch-depth: 0` の `actions/checkout` には、`filter: blob:none` を `fetch-depth` の直後に付ける。
全部のブランチを取ると、保管ブランチ `pages-store`（展開で数百 MB）まで入る。`filter` を付けると、blob は読むものだけをその場で取る。
`libs/ci/tests/test_workflow_checkouts.py` が、全 workflow でこれを固定する。

# workflow の一覧

- `ci.yml`: PR・merge queue で、変更が届いたテストスイートを devcontainer で検証する。`checks` の 4 つの job、テストレベルと project の組ごとの `tests`、`coverage` を `ci-result` にまとめ、`version-plan` も動かす
  - `checks` の job は、次の 4 つ
    - `checks (hooks)`: hook の stage（pre-commit・pre-push）を実行する
    - `checks (lint-<組>)`: 組の project の lint を実行する。組は `pecot-workflow`・`pecot-visual`・`others`
  - tests の job は、テストスイートに環境変数 `PECOT_TEST_LEVEL` でテストレベルを渡し、そのテストレベルのテストだけを実行する。target の分け方と入力は変更しない
  - tests の job は、実行の後に `level_results.py check` で結果のテストレベルを確かめる。job のテストスイートが、job のテストレベルの結果を 1 件も出力しないと失敗する。`report-lanes.json` の `levels` に無いテストレベルの結果があるときも失敗する
  - `coverage` の job は、tests の job が上げた vitest の blob を設定ごとに合算し、カバレッジの閾値を判定する。blob の artifact は `coverage-blobs-<slug>`（1 日）で、判定は `libs/ci/bin/check-coverage.sh` が行う
  - tests の job は job 内に nx リモートキャッシュのサーバを持ち、同じ PR の前の run で成功したテストスイートの結果だけを取り込む
  - 同じリポの PR とマージキューの run は、tests の job が Allure の結果を `level-results-<slug>`（7 日）に上げる
    - `ci-result` の job が、すべての job の結果を 1 つの `allure-results` と、テストスイートの一覧 `allure-results-index`（30 日）にまとめる。結果の欠けた job があれば、まとめない
    - マージキューの lanes の job は、変更が届いたテストスイートと結果を持つ run を `lane-sources` に上げる
    - `allure-results` と `lane-sources` は、開発版のテストレポートの材料
  - workflow の env で `PECOT_REPORT_SITE_URL` に開発版の URL を渡す。PR とマージキューで nx のキャッシュの hash をそろえるため
  - 公開サイトは作らない
  - `pecot-workflow:test-features-system` と `pecot-tools:test-features-system` は、外のテスト環境につなぐ。
    `lanes` の job が、`report-lanes.json` の `secrets` を持つこの 2 つを、テストスイートごとの `system-tests` の job に振り分ける。
    `id-token: write` の権限と鍵は、その job だけに付与する。
    `pecot-workflow` はリポの App `pecot-ci-sandbox-writer` のトークン、`pecot-tools` は OIDC で引き受けたロールを使う
    - `pecot-workflow` の書き先は、CI 専用のテスト環境 `pecotcraft/pecot-ci-sandbox` とボード 33。job の環境変数 `PECOT_SANDBOX_REPOSITORY`・`PECOT_SANDBOX_PROJECT_NUMBER` で渡す
    - `pecot-workflow:test-features-system` は、concurrency の group `pecot-ci-sandbox-writer` で順番を待つ。`queue: max` を付けているので、ほかの run と同時に実行されず、取り消されない。
      テストの実行の前と後に、`sandbox-sweep.sh --reset-main` が PR の番号の付いた Issue・PR・ブランチを削除する。続けて、main を Scenario が作成していない最新の commit へ強制的に戻す。取り消された run が残したものを片付けるためだ。main を戻すので、Scenario の commit は main で増え続けない
    - App のトークンは 1 時間で失効する。そのため、dev container の環境変数に App の鍵も設定し、scenario-runs が Scenario ごとにトークンを作成し直す。`sandbox-sweep.sh` の直前にも、トークンを作成し直す
    - fork の PR の run は secret を読めないので、`lanes` の job がこのテストスイートを matrix から除外し、警告を表示する
- `devcontainer-image.yml`: CI 用の devcontainer イメージを GHCR に載せる（`.claude/rules/devcontainer.md`）
- `release.yml`: 人が手で起動する。入力 `dry-run`（既定 `true`）では案だけを出す。本番は一時ブランチへ push してタグと Release を出し、その後で `main` を取り込んで push する
- `publish-npm.yml`: MCP サーバの tgz を npm へ publish する。初回の公開は `.claude/rules/npm-publish.md`
  - 正式版は、tag を渡した dispatch で Release の tgz を出す
  - 開発版は、main への push で変わったプラグインだけを devcontainer で作り、`@pecot/<name>-mcp` の dist-tag `next` で出す。visual は監査を通してから作る。開発版の監査は high 以上を警告にとどめ、本番のリリースだけが止まる
- `pages-build.yml`: 公開サイトの 1 つの側（リリース版・開発版・PR 版）を devcontainer で作り、artifact に上げる。テストは動かさず、サイトは定義書と、`.feature` の Rule から作る各ページの「機能要件」の表を載せる
  - 手での起動は `side`（`release`・`dev`）を取り、main からだけ動く。release.yml の本番が land の後に `side=release` で起こす
  - 同じリポの PR では、開いたときと push のたびに PR 版を作る。fork の PR と `closed` では、何も作らずに終わる。`closed` は、pages-deploy に閉じた PR の掃除をさせるため
  - PR の起動は、サイトの材料（定義書・`libs/interface-spec/docs/**`・ビルドの環境）を変える PR だけ。`paths` で絞る
- `pages-deploy.yml`: `pages-build.yml` と `test-report.yml` の完了で動き、run の出どころを API で確かめる。保管ブランチ `pages-store` のその側だけを差し替え、GitHub Pages に公開する
  - `test-report.yml` の run は、レポートを `<側>/test-report/` に置く。定義書を差し替えても、レポートは残る
  - `pages-store` へは専用の App（秘密鍵は environment `pages-store`）でだけ書く。手での起動は `pages-store` の今の中身を公開し直す
  - job は verify・store・deploy の 3 つ。store が保管して `github-pages` の artifact を上げ、deploy が公開する
  - PR 版を公開したら、deploy の job が PR の head に commit status `pages / preview` を付ける。保管の変更が無ければ、store の job が付ける
- `test-report.yml`: Allure Report を作り、artifact `test-report-<side>`（7 日）に上げる
  - main への push で開発版を作る。手での起動は `side`（`release`・`dev`）を取り、main からだけ動く。release.yml の本番が land の後に `side=release` で起こす
  - `side` の job が材料と matrix を決める。`tests` がテストスイートごとに dev container で動かし、結果を `allure-results-<slug>`（1 日）に上げる。`report` がレポートを作る
  - リリース版は、`report-lanes.json` の `ci_only` が true のテストスイートを除いて、すべてのテストスイートを実行する。開発版は、`dev_sources.py` が ci の結果と前の開発版の `lane-latest`（90 日）からテストスイートを拾い、結果の無いテストスイートだけを実行する。実行するテストスイートが無ければ tests の job はスキップされる
  - `ci_only` のテストスイート（`test-features-system`）は、テスト環境の鍵を ci の run が読めるので、ci だけで実行する。開発版とリリース版は、ci の結果を使う。結果が無ければ、さらに前のコミットの ci の結果を使う。どのコミットにも結果が無ければ、レポートに含めない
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
- `dependabot-prs.yml`: 人の判断を待つ dependabot の PR を Tracker 1 件にそろえる
- `security-alerts.yml`: main の security alert を Tracker 1 件にそろえる
- 上の 2 本は App の webhook と Scheduler で起動し、cron は補助
  - 変数 `PECOT_DEPENDABOT_PRS_APP_CLIENT_ID`・`PECOT_SECURITY_ALERTS_APP_CLIENT_ID` が空の間は動かない
- `pecot-board-sync.yml`: ボードの列と札を判定どおりに直す。`actions/workflows/pecot-board-sync.yml` の写しで、pecot の action だけ `./actions/<処理>` で呼ぶ
  - PR と Issue のイベントと、Scheduler（毎時）で起動する。変数 `PECOT_BOARD_SYNC_APP_CLIENT_ID` が空の間は動かない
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
- テスト環境を比べる・片付ける `sandbox-ops.yml` は、`pecotcraft/pecot-sandbox` と `pecotcraft/pecot-ci-sandbox` にある。手順は `sandbox-check` スキル
