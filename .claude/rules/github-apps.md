# GitHub App・PAT・鍵の決まり

GitHub の App・PAT と、その鍵を置く variable・secret の名前と置き場所を決めます。
App や鍵を足す・変えるときは、先にこのページの表を読み、決まりに合う名前と置き場所を決めてから作ります。表も同じ変更で直します。

## 決まり

1. App は役割ごとに 1 つ作る。別の役割の App を借りない
   - 利用者に配布する App は、役割 workflow の 1 つだけにする。役割 workflow は、github-ops とボードの同期の両方を受け持つ。役割 board-sync は、App の代わりにボードを同期する PAT だけを指し、App を持たない。利用者に配布するワークフローが新しい権限を使用するときは、その権限をこの App の manifest に追加する
   - このリポとテスト環境だけが使用する App は、役割ごとに 1 つずつ作成し、利用者には配布しない
2. 名前は役割から付ける。配布物・このリポ・テスト環境で同じ形にする
   - App は `pecot-<役割>`
     - pecot-workflow が配布する manifest で作成する App は、`pecot-<役割>-<owner>` にする。`<owner>` は、App を入れるリポの owner の名前。App の名前は GitHub 全体で一意なので、利用者ごとに名前が重ならないようにする。使い捨てのリポの App の名前は、4 番に従う
   - 鍵の名前は、役割の名前を大文字の `_` つなぎにした `PECOT_<役割>` で始める。App の名前に `<owner>` があっても、鍵の名前には含めない。どの利用者のリポでも、ワークフローが同じ名前の鍵を読むため
     - App の鍵は、variable `PECOT_<役割>_APP_CLIENT_ID` と secret `PECOT_<役割>_APP_PRIVATE_KEY`
     - PAT は、secret `PECOT_<役割>_TOKEN`
     - App・PAT でない値は、`PECOT_<役割>_<中身>`（例: `PECOT_TEST_REPORT_HISTORY_ROLE_ARN`）
   - Lambda の環境変数も、役割ごとの値は `PECOT_<役割>_` で始める
3. 例外は、外の仕組みが名前を決めているものだけにする。今は次の 2 つ
   - `CLAUDE_CODE_OAUTH_TOKEN`。claude-code-action の公式の導入（`/install-github-app`）がこの名前で作る
   - `CONTEXT7_API_KEY`。Context7 の CLI と公式のプラグインがこの名前を読む。secret・devcontainer の `containerEnv`・クラウドの環境の設定のどこでも、この名前にする
4. `pecotcraft/pecot` とテスト環境の同じ役割には、同じ App・PAT を使い、鍵を 1 つにする
   - 導入の手順を確かめる使い捨てのリポ（`pecotcraft/cuj-<Issue番号>-<乱数>`）では、確かめごとに `pecot-<役割>-cuj-<Issue番号>-<乱数>` の App を作る。ほかの App は借りない
5. 鍵は、組織の Actions の secret・variable に置く。公開先は「Selected repositories」にして、使うリポだけを選ぶ
   - CI の一時的なリポ（`pecotcraft/pecot-ci-tmp-*`）が読む鍵だけは、公開先を「All repositories」にする。run ごとに作成するリポは、公開先に選べない。対象は、テスト環境の表の workflow・attach・モデル・Context7
   - リポ・Environment に置くのは、GitHub の仕組みで組織に置けない鍵だけにする。今は次の 4 つ
     - main の決まった job だけに渡す鍵（6 番）。組織には Environment が無い
     - GitHub Free の組織の private のリポが読む鍵。private のリポは、組織の secret・variable を読めない
     - 使い捨てのリポの App の鍵（4 番）。組織には同じ名前の鍵を 1 つしか置けない
     - テスト環境の振る舞いの変数（`PECOT_REVIEW_*`・`PECOT_HANDOFF_*`）。一時的なリポは公開先に選べないので、組織に登録すると公開先が「All repositories」になり、テスト用のモデルの値が `pecotcraft/pecot` にも適用される
   - 組織に置いた鍵の公開先のリポには、同じ名前の鍵を置かない。同じ名前の鍵は下の階層の値が使われ、組織の値は使われない
   - `app_create` のシステム統合テストは、CI の一時的なリポに、テスト用の値の `PECOT_WORKFLOW_APP_*` を登録し、Scenario の終了時に削除する。このテストの鍵だけは、公開先のリポに同じ名前の鍵を登録してよい
   - 使い捨てのリポを組織の鍵の公開先に選んだら、確かめの後に公開先から外す
6. main の決まった job だけに渡す鍵は、役割の名前の Environment に置く。値が同じでも、リポごとの Environment に置く
   - job の `if` で読む variable は、Environment に置かない。`if` は Environment の値を読めない
7. Dependabot の起こす run で読む鍵は、組織の Dependabot の secret に、Client ID も含めて置く。Actions の secret は、Dependabot の起こす run から読めない
8. App を入れる先は、使うリポだけにする。Webhook は、受ける役割の App だけが持つ
9. pecot-workflow が配布する manifest の権限を変更する PR は、pecot-workflow の version plan に、その権限と利用者の手順を記載する
   - manifest は `plugins/pecot-workflow/cli/templates/app/manifest.json`
   - 対象は、権限を追加する変更と、権限の段階を上げる変更（`read` から `write`、`write` から `admin`）
   - 手順は、App の設定画面で権限を変更し、インストールの画面で変更の要求を承認する操作にする

## 配布するもの

利用者のリポに置く名前です。ワークフローごとに要るものは、ワークフローの先頭のコメントにあります。

| 役割 | 種類 | 名前 | 使うワークフロー |
|:---|:---|:---|:---|
| workflow | App（利用者が作る） | `PECOT_WORKFLOW_APP_CLIENT_ID`・`PECOT_WORKFLOW_APP_PRIVATE_KEY` | `pecot-github-ops.yml`（必須）・`pecot-board-sync.yml` |
| board-sync | PAT（App の代わりに使うとき） | `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` | `pecot-board-sync.yml` |
| attach | fine-grained PAT | `PECOT_ATTACH_TOKEN` | `pecot-github-ops.yml` の `pr-attach` だけ |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` か、`PECOT_AGENT_ANTHROPIC_*` の 4 つ | `pecot-review.yml`・`pecot-handoff.yml` |
| Context7 | API キー（任意） | `CONTEXT7_API_KEY` | `pecot-review.yml`。無ければキー無しでつなぐ |

利用者は、表の鍵を組織の secret・variable に登録します。GitHub Free の組織の private のリポと、個人のアカウントのリポでは、リポに登録します。

## このリポ（`pecotcraft/pecot`）

| 役割 | App | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| workflow | `pecot-workflow-pecotcraft` | `PECOT_WORKFLOW_APP_*` | 組織 | 配布物の写しの `pecot-github-ops.yml`・`pecot-board-sync.yml` |
| attach | PAT | `PECOT_ATTACH_TOKEN` | 組織 | 配布物の写しの `pecot-github-ops.yml` の `pr-attach` |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` | 組織の secret | 配布物の写しの `pecot-review.yml`・`pecot-handoff.yml` |
| Context7 | API キー | `CONTEXT7_API_KEY` | Actions は組織の secret で、公開先は `pecotcraft/pecot`・`pecotcraft/pecot-sandbox`。開発環境は、devcontainer の `containerEnv` がホストの環境変数から渡す。クラウドの環境は Network secrets（`cloud-environment.md`） | 配布物の写しの `pecot-review.yml`、pecot-workflow の `context7` |
| release | `pecot-release` | `PECOT_RELEASE_APP_CLIENT_ID`・`PECOT_RELEASE_APP_PRIVATE_KEY` | Client ID は組織、秘密鍵は Environment `release-plan` | `release.yml`。ruleset `main`・`release-tags` の bypass |
| dependabot-update | `pecot-dependabot-update` | `PECOT_DEPENDABOT_UPDATE_APP_CLIENT_ID`・`PECOT_DEPENDABOT_UPDATE_APP_PRIVATE_KEY` | 組織の Dependabot の secret | `dependabot-commit.yml`・`dependabot-auto-merge.yml` |
| dependabot-prs | `pecot-dependabot-prs` | `PECOT_DEPENDABOT_PRS_APP_*` | 組織。Lambda の分は SSM | `dependabot-prs.yml`、Lambda の webhook |
| security-alerts | `pecot-security-alerts` | `PECOT_SECURITY_ALERTS_APP_*` | 組織。Lambda の分は SSM | `security-alerts.yml`、Lambda の webhook |
| issue-surface-drift | `pecot-issue-surface-drift` | `PECOT_ISSUE_SURFACE_DRIFT_APP_*` | 組織 | `issue-surface-drift.yml` |
| scheduler | `pecot-scheduler` | Lambda の環境変数 `PECOT_SCHEDULER_APP_*` と SSM | SSM | Lambda の毎時の起動（4 つの workflow の dispatch） |
| pages-store | `pecot-pages-store` | `PECOT_PAGES_STORE_APP_*` | Environment `pages-store` | `pages-deploy.yml`。ruleset `pages-store` の bypass |
| test-report-history | AWS のロール（App ではない） | `PECOT_TEST_REPORT_HISTORY_*` | Environment `test-report-history` | `test-report.yml` |
| board-sync-deploy | AWS のロール（App ではない） | `PECOT_BOARD_SYNC_DEPLOY_ROLE_ARN`・`PECOT_BOARD_SYNC_DEPLOY_ASSIGNEE` | 組織の variable。job の `if` で読むので、Environment には置かない。Environment `board-sync-deploy` の job だけがロールを引き受けられる。この Environment は、deployment branches and tags をブランチ `main` だけにし、鍵は置かない | `deploy-board-sync.yml` |
| ci-sandbox-writer | `pecot-ci-sandbox-writer` | `PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID`・`PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY` | Client ID は組織の variable、秘密鍵は組織の secret に登録する。どちらも組織の Dependabot の secret にも登録する。App の対象は「All repositories」にする。CI の一時的なリポを作成・削除するので、Administration の書き込みを持つ。`app_create` のテストが一時的なリポに鍵を登録するので、Secrets と Variables の書き込みも持つ。Variables の書き込みは、`sandbox-repo.sh create` が一時的なリポに振る舞いの変数を登録するときにも使用する。一時的なリポと `pecotcraft/pecot-sandbox` の ruleset `main` の bypass に入れる | `system-integration.yml`・`test-report.yml`・`ci.yml` の `pecot-workflow:test-features-github`・`pecot-actions:test-features-github`・`ci:test-features-github` が、一時的なリポを作成・削除し、テストで書き込む。`sandbox-workflows-sync.yml` が `pecotcraft/pecot-sandbox` の main のワークフローの写しを更新する |
| npm-publish | npm の trusted publisher（App ではない） | 鍵は登録しない | Environment `npm-publish`。deployment branches and tags を、ブランチ `main` とタグ `pecot-*-v*` だけにする。3 つの `@pecot/<name>-mcp` の trusted publisher に、同じ Environment を登録する | `publish-npm.yml` の `publish`・`publish-dev` |
| ci-aws-reader | テスト用の AWS アカウントのロール（App ではない） | `PECOT_CI_AWS_READER_ROLE_ARN`・`PECOT_CI_AWS_READER_REGION`・`PECOT_CI_AWS_READER_SSO_START_URL`・`PECOT_CI_AWS_READER_SSO_REGION`・`PECOT_CI_AWS_READER_ACCOUNT_ID`・`PECOT_CI_AWS_READER_SSO_ROLE_NAME` | 組織の variable に登録し、組織の Dependabot の secret にも登録する。期限切れの認証情報は GitHub に登録せず、テスト用アカウントの SSM のパラメータ `/pecot-ci-aws-reader/expired-credentials` に、Lambda 関数が毎日保存する。Environment `ci-aws-reader` の job だけがロールを引き受けられる。この Environment は、deployment branches and tags をブランチ `main` と `gh-readonly-queue/main/*` だけにし、main とマージキューの実行だけを許可する。この Environment に鍵は置かない | `system-integration.yml`・`test-report.yml`・`ci.yml` の `pecot-tools:test-features-aws` と `ci:test-features-aws` が OIDC でロールを引き受ける。`ci.yml` は、PR で追加したテストだけをマージキューで実行する |

Lambda の SSM の鍵は、Actions の鍵とは別に作った秘密鍵です。

## テスト環境（`pecotcraft/pecot-sandbox`・`pecotcraft/pecot-ci-tmp-*`）

テスト環境は 2 種類あります。`pecotcraft/pecot-sandbox`（ボード 3）は、スレッドが確かめに使います。一時的なリポ（`pecotcraft/pecot-ci-tmp-*`、ボード 33）は、CI の job が作成し、テストの後に削除します。job は `system-integration.yml`・`test-report.yml`・`ci.yml` にあります。

一時的なリポは run ごとに名前が変わるので、App の workflow と attach の PAT は、対象を「All repositories」にします。鍵の公開先は、5 番のとおり「All repositories」にします。
sandbox-ops の App と鍵は、`pecotcraft/pecot-sandbox` だけが対象です。一時的なリポには `sandbox-ops.yml` を置きません。

| 役割 | App・PAT | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| workflow | `pecot-workflow-pecotcraft` | `PECOT_WORKFLOW_APP_*` | 組織 | `pecot-github-ops.yml`・`pecot-board-sync.yml` の写し |
| attach | PAT | `PECOT_ATTACH_TOKEN` | 組織 | `pecot-github-ops.yml` の写し |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN`・`PECOT_AGENT_ANTHROPIC_*` | 組織。`CLAUDE_CODE_OAUTH_TOKEN` は `pecotcraft/pecot` と同じ値 | 配布物の写し |
| Context7 | API キー | `CONTEXT7_API_KEY` | 組織の secret で、`pecotcraft/pecot` と同じ値 | `pecot-review.yml` の写し |
| sandbox-ops | `pecot-sandbox-ops` | `PECOT_SANDBOX_OPS_APP_CLIENT_ID`・`PECOT_SANDBOX_OPS_APP_PRIVATE_KEY` | 組織 | テスト環境だけの `sandbox-ops.yml` |
| 振る舞いの変数 | — | `PECOT_REVIEW_*`・`PECOT_HANDOFF_*` | テスト環境のリポの variable。`pecotcraft/pecot-sandbox` には `gh` で登録し、一時的なリポには `sandbox-repo.sh create` が登録する。値は `tools/ci/src/sandbox-repo-variables.json` と同じにする | `pecot-review.yml`・`pecot-handoff.yml` の写し |

## 使い捨てのリポ（`pecotcraft/cuj-<Issue番号>-<乱数>`）

導入の手順をたどる確かめのために、利用者が作る App です。名前と置き場所は、決まりの 4 番・5 番の使い捨てのリポの行に従います。
`PECOT_REVIEW_*`・`PECOT_HANDOFF_*` は登録せず、利用者と同じ既定値で実行します。

| 役割 | App・PAT | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| workflow | `pecot-workflow-cuj-<Issue番号>-<乱数>` | `PECOT_WORKFLOW_APP_*` | リポ。リポと一緒に消える | 導入の手順で置いたワークフロー |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` | 組織の secret。公開先に、使い捨てのリポを足す。消すときに外す | 導入の手順で置いたワークフロー |
