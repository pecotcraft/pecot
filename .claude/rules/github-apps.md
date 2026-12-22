# GitHub App・PAT・鍵の決まり

GitHub の App・PAT と、その鍵を置く variable・secret の名前と置き場所を決めます。
App や鍵を足す・変えるときは、先にこのページの表を読み、決まりに合う名前と置き場所を決めてから作ります。表も同じ変更で直します。

## 決まり

1. App は役割ごとに 1 つ作る。別の役割の App を借りない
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
   - リポ・Environment に置くのは、GitHub の仕組みで組織に置けない鍵だけにする。今は次の 3 つ
     - main の決まった job だけに渡す鍵（6 番）。組織には Environment が無い
     - GitHub Free の組織の private のリポが読む鍵。private のリポは、組織の secret・variable を読めない
     - 使い捨てのリポの App の鍵（4 番）。組織には同じ名前の鍵を 1 つしか置けない
   - 組織に置いた鍵の公開先のリポには、同じ名前の鍵を置かない。同じ名前の鍵は下の階層の値が使われ、組織の値は使われない
   - 使い捨てのリポを組織の鍵の公開先に選んだら、確かめの後に公開先から外す
6. main の決まった job だけに渡す鍵は、役割の名前の Environment に置く。値が同じでも、リポごとの Environment に置く
   - job の `if` で読む variable は、Environment に置かない。`if` は Environment の値を読めない
7. Dependabot の起こす run で読む鍵は、組織の Dependabot の secret に、Client ID も含めて置く。Actions の secret は、Dependabot の起こす run から読めない
8. App を入れる先は、使うリポだけにする。Webhook は、受ける役割の App だけが持つ

## 配布するもの

利用者のリポに置く名前です。ワークフローごとに要るものは、ワークフローの先頭のコメントにあります。

| 役割 | 種類 | 名前 | 使うワークフロー |
|:---|:---|:---|:---|
| agent | App（利用者が作る） | `PECOT_AGENT_APP_CLIENT_ID`・`PECOT_AGENT_APP_PRIVATE_KEY` | `pecot-github-ops.yml`（必須） |
| board-sync | App（利用者が作る）か PAT | App: `PECOT_BOARD_SYNC_APP_CLIENT_ID`・`PECOT_BOARD_SYNC_APP_PRIVATE_KEY`。PAT: `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` | `pecot-board-sync.yml` |
| attach | fine-grained PAT | `PECOT_ATTACH_TOKEN` | `pecot-github-ops.yml` の `pr-attach` だけ |
| review | Claude の GitHub App | 名前は登録しない。App をリポに入れるだけ | `pecot-review.yml` |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` か、`PECOT_AGENT_ANTHROPIC_*` の 4 つ | `pecot-review.yml`・`pecot-handoff.yml` |
| Context7 | API キー（任意） | `CONTEXT7_API_KEY` | `pecot-review.yml`。無ければキー無しでつなぐ |

## このリポ（`pecotcraft/pecot`）

| 役割 | App | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| board-sync | `pecot-board-sync` | `PECOT_BOARD_SYNC_APP_*` | 組織 | `pecot-board-sync.yml`（配布物の写し）。PAT の `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` は置かない |
| agent | まだ置かない | `PECOT_AGENT_APP_*` はまだ置かない | — | 配布物の写しの `pecot-github-ops.yml` が読む |
| workflow | `pecot-workflow-pecotcraft` | `PECOT_WORKFLOW_APP_*` | 組織 | 読むワークフローはまだ無い。配布物のワークフローを変更した後に、配布物の写しの `pecot-github-ops.yml`・`pecot-board-sync.yml` が読む |
| attach | PAT | `PECOT_ATTACH_TOKEN` | 組織 | 配布物の写しの `pecot-github-ops.yml` の `pr-attach` |
| review | Claude の GitHub App | 名前は登録しない | — | 配布物の写しの `pecot-review.yml` |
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
| ci-sandbox-writer | `pecot-ci-sandbox-writer` | `PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID`・`PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY` | Client ID は組織の variable、秘密鍵は組織の secret に登録する。どちらも組織の Dependabot の secret にも登録する。App は CI 専用のテスト環境 `pecotcraft/pecot-ci-sandbox` にだけインストールし、その ruleset `main` の bypass に入れる | `ci.yml` の `pecot-workflow:test-features-system` がテスト環境に書き込む |
| ci-aws-reader | テスト用の AWS アカウントのロール（App ではない） | `PECOT_CI_AWS_READER_ROLE_ARN`・`PECOT_CI_AWS_READER_REGION`・`PECOT_CI_AWS_READER_SSO_START_URL`・`PECOT_CI_AWS_READER_SSO_REGION`・`PECOT_CI_AWS_READER_ACCOUNT_ID`・`PECOT_CI_AWS_READER_SSO_ROLE_NAME`・`PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS` | `PECOT_CI_AWS_READER_EXPIRED_CREDENTIALS` は組織の secret、ほかは組織の variable に登録する。どれも組織の Dependabot の secret にも登録する | `ci.yml` の `pecot-tools:test-features-system` が OIDC でロールを引き受ける |

Lambda の SSM の鍵は、Actions の鍵とは別に作った秘密鍵です。

## テスト環境（`pecotcraft/pecot-sandbox`・`pecotcraft/pecot-ci-sandbox`）

テスト環境は 2 つあります。`pecotcraft/pecot-sandbox`（ボード 3）はスレッドが確かめに使い、`pecotcraft/pecot-ci-sandbox`（ボード 33）は PR の CI だけが使います。
2 つのリポには同じ App を入れ、同じ値の鍵は、5 番のとおり組織の secret・variable に 1 つ置きます。公開先は 2 つのテスト環境です。
board-sync・workflow・attach・モデル・Context7 の鍵は `pecotcraft/pecot` と同じもので、`pecotcraft/pecot` も公開先に入れます。

| 役割 | App・PAT | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| agent | `pecot-agent-sandbox` | `PECOT_AGENT_APP_*` | 組織 | `pecot-github-ops.yml` の写し |
| review | Claude の GitHub App | 名前は登録しない | App を 2 つのテスト環境のリポに入れる | `pecot-review.yml` の写し |
| board-sync | `pecot-board-sync` | `PECOT_BOARD_SYNC_APP_*` | 組織 | `pecot-board-sync.yml` の写し |
| workflow | `pecot-workflow-pecotcraft` | `PECOT_WORKFLOW_APP_*` | 組織 | 読むワークフローはまだ無い。配布物のワークフローを変更した後に、`pecot-github-ops.yml`・`pecot-board-sync.yml` の写しが読む |
| attach | PAT | `PECOT_ATTACH_TOKEN` | 組織 | `pecot-github-ops.yml` の写し |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN`・`PECOT_AGENT_ANTHROPIC_*` | 組織。`CLAUDE_CODE_OAUTH_TOKEN` は `pecotcraft/pecot` と同じ値 | 配布物の写し |
| Context7 | API キー | `CONTEXT7_API_KEY` | 組織の secret で、`pecotcraft/pecot` と同じ値 | `pecot-review.yml` の写し |
| sandbox-ops | `pecot-sandbox-ops` | `PECOT_SANDBOX_OPS_APP_CLIENT_ID`・`PECOT_SANDBOX_OPS_APP_PRIVATE_KEY` | 組織 | テスト環境だけの `sandbox-ops.yml` |
| 振る舞いの変数 | — | `PECOT_REVIEW_*`・`PECOT_HANDOFF_*` | 組織の variable | `pecot-review.yml`・`pecot-handoff.yml` の写し |

## 使い捨てのリポ（`pecotcraft/cuj-<Issue番号>-<乱数>`）

導入の手順をたどる確かめのために、利用者が作る App です。名前と置き場所は、決まりの 4 番・5 番の使い捨てのリポの行に従います。

| 役割 | App・PAT | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| agent | `pecot-agent-cuj-<Issue番号>-<乱数>` | `PECOT_AGENT_APP_*` | リポ。リポと一緒に消える | 導入の手順で置いたワークフロー |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` | 組織の secret。公開先に、使い捨てのリポを足す。消すときに外す | 導入の手順で置いたワークフロー |
