# GitHub App・PAT・鍵の決まり

GitHub の App・PAT と、その鍵を置く variable・secret の名前と置き場所を決めます。
App や鍵を足す・変えるときは、先にこのページの表を読み、決まりに合う名前と置き場所を決めてから作ります。表も同じ変更で直します。

## 決まり

1. App は役割ごとに 1 つ作る。別の役割の App を借りない
2. 名前は役割から付ける。配布物・このリポ・テスト環境で同じ形にする
   - App は `pecot-<役割>`
     - `app_create` で作成する App は、`pecot-<役割>-<owner>` にする。`<owner>` は、App を入れるリポの owner の名前。App の名前は GitHub 全体で一意なので、利用者ごとに名前が重ならないようにする
   - 鍵の名前は、App の名前を大文字の `_` つなぎにした `PECOT_<役割>` で始める
     - App の鍵は、variable `PECOT_<役割>_APP_CLIENT_ID` と secret `PECOT_<役割>_APP_PRIVATE_KEY`
     - PAT は、secret `PECOT_<役割>_TOKEN`
     - App・PAT でない値は、`PECOT_<役割>_<中身>`（例: `PECOT_TEST_REPORT_HISTORY_ROLE_ARN`）
   - Lambda の環境変数も、役割ごとの値は `PECOT_<役割>_` で始める
3. 例外は、外の仕組みが名前を決めているものだけにする。今は次の 2 つ
   - `CLAUDE_CODE_OAUTH_TOKEN`。claude-code-action の公式の導入（`/install-github-app`）がこの名前で作る
   - `CONTEXT7_API_KEY`。Context7 の CLI と公式のプラグインがこの名前を読む。secret・devcontainer の `containerEnv`・クラウドの環境の設定のどこでも、この名前にする
4. 同じ役割を本番とテスト環境に分けるときは、テスト環境の App の名前を、本番の App の名前の末尾に `-sandbox` を含めた名前にする。鍵の名前は同じにする。どちらの値かは、置くリポで分かれる
   - 例: `pecot-workflow-pecotcraft` のテスト環境の App は、`pecot-workflow-pecotcraft-sandbox`
   - 導入の手順を確かめる使い捨てのリポ（`pecotcraft/cuj-<Issue番号>-<乱数>`）では、確かめごとに `pecot-<役割>-cuj-<Issue番号>-<乱数>` の App を作る。テスト環境の App は借りない
5. 鍵は、その鍵を使うワークフローのあるリポから読める所に置く。`app_create` で作成する App の鍵は、組織の Actions の secret・variable に 1 組置き、公開先で使うリポを選ぶ。
   ほかの鍵は、値がリポで違えば使うリポに置き、同じ値を複数のリポで使えば組織の Actions の secret・variable に 1 つ置く。テスト環境の App と鍵は `pecotcraft/pecot-sandbox` だけに置き、このリポには置かない
   - 組織には同じ名前の鍵を 1 組しか置けない。テスト環境の `app_create` の鍵は、`pecotcraft/pecot-sandbox` のリポに置く
   - 使い捨てのリポの App と鍵は、そのリポだけに置き、確かめの後にリポと一緒に消す。モデルの認証のように組織に置く鍵は、公開先に使い捨てのリポを足し、消すときに外す
   - 組織に置く鍵の公開先は「Selected repositories」にして、使うリポだけを選ぶ
   - GitHub Free の組織では、private のリポから組織の secret・variable を読めない。その場合は、値が同じでも使うリポに置く
   - 組織に置いた鍵の公開先のリポには、同じ名前の鍵をリポ・Environment に置かない。同じ名前の鍵は下の階層の値が使われ、組織の値は使われない。公開先でないリポには置ける
   - 6 番で Environment に置く鍵は、値が同じでもリポごとの Environment に置く。組織には Environment が無い
   - 7 番の Dependabot の secret も、値が同じなら組織の Dependabot の secret に置く。Actions の secret は、Dependabot の起こす run から読めない
6. リポの中で、main の決まった job だけに渡す鍵は、役割の名前の Environment に置く。ほかはリポの Actions に置く
   - job の `if` で読む variable は、リポの Actions に置く。Environment には置かない
7. Dependabot の起こす run で読む鍵は、Dependabot の secret に、Client ID も含めて置く
8. App を入れる先は、使うリポだけにする。Webhook は、受ける役割の App だけが持つ

## 配布するもの

利用者のリポに置く名前です。雛形ごとに要るものは、雛形の先頭のコメントにあります。

| 役割 | 種類 | 名前 | 使う雛形 |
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
| board-sync | `pecot-board-sync` | `PECOT_BOARD_SYNC_APP_*` | リポ | `pecot-board-sync.yml`（配布物の写し）。PAT の `PECOT_BOARD_SYNC_USE_PAT`・`PECOT_BOARD_SYNC_TOKEN` は置かない |
| agent | まだ置かない | `PECOT_AGENT_APP_*` はまだ置かない | — | 配布物の写しの `pecot-github-ops.yml` が読む |
| workflow | `pecot-workflow-pecotcraft` | `PECOT_WORKFLOW_APP_*` | 組織の variable・secret で、公開先は `pecotcraft/pecot` だけ | 読むワークフローはまだ無い。雛形を変更した後に、配布物の写しの `pecot-github-ops.yml`・`pecot-board-sync.yml` が読む |
| attach | PAT | `PECOT_ATTACH_TOKEN` | リポ | 配布物の写しの `pecot-github-ops.yml` の `pr-attach` |
| review | Claude の GitHub App | 名前は登録しない | — | 配布物の写しの `pecot-review.yml` |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` | 組織の secret | 配布物の写しの `pecot-review.yml`・`pecot-handoff.yml` |
| Context7 | API キー | `CONTEXT7_API_KEY` | Actions は組織の secret で、公開先は `pecotcraft/pecot`・`pecotcraft/pecot-sandbox`。開発環境は、devcontainer の `containerEnv` がホストの環境変数から渡す。クラウドの環境は Network secrets（`cloud-environment.md`） | 配布物の写しの `pecot-review.yml`、pecot-workflow の `context7` |
| release | `pecot-release` | `PECOT_RELEASE_APP_CLIENT_ID`・`PECOT_RELEASE_APP_PRIVATE_KEY` | Client ID はリポ、秘密鍵は Environment `release-plan` | `release.yml`。ruleset `main`・`release-tags` の bypass |
| dependabot-update | `pecot-dependabot-update` | `PECOT_DEPENDABOT_UPDATE_APP_CLIENT_ID`・`PECOT_DEPENDABOT_UPDATE_APP_PRIVATE_KEY` | Dependabot の secret | `dependabot-commit.yml`・`dependabot-auto-merge.yml` |
| dependabot-prs | `pecot-dependabot-prs` | `PECOT_DEPENDABOT_PRS_APP_*` | リポ。Lambda の分は SSM | `dependabot-prs.yml`、Lambda の webhook |
| security-alerts | `pecot-security-alerts` | `PECOT_SECURITY_ALERTS_APP_*` | リポ。Lambda の分は SSM | `security-alerts.yml`、Lambda の webhook |
| issue-surface-drift | `pecot-issue-surface-drift` | `PECOT_ISSUE_SURFACE_DRIFT_APP_*` | リポ | `issue-surface-drift.yml` |
| scheduler | `pecot-scheduler` | Lambda の環境変数 `PECOT_SCHEDULER_APP_*` と SSM | SSM | Lambda の毎時の起動（4 つの workflow の dispatch） |
| pages-store | `pecot-pages-store` | `PECOT_PAGES_STORE_APP_*` | Environment `pages-store` | `pages-deploy.yml`。ruleset `pages-store` の bypass |
| test-report-history | AWS のロール（App ではない） | `PECOT_TEST_REPORT_HISTORY_*` | Environment `test-report-history` | `test-report.yml` |
| scenario-aws-read | AWS のロール（App ではない） | `PECOT_SCENARIO_AWS_READ_ROLE_ARN` | Environment `scenario-aws-read`。デプロイ先は「Selected branches and tags」で、種類が Branch の `main` だけ | `scenario-aws-read.yml` |

Lambda の SSM の鍵は、Actions の鍵とは別に作った秘密鍵です。

## テスト環境（`pecotcraft/pecot-sandbox`）

| 役割 | App・PAT | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| agent | `pecot-agent-sandbox` | `PECOT_AGENT_APP_*` | リポ | `pecot-github-ops.yml` の写し |
| review | Claude の GitHub App | 名前は登録しない | App をテスト環境のリポに入れる | `pecot-review.yml` の写し |
| board-sync | `pecot-board-sync-sandbox` | `PECOT_BOARD_SYNC_APP_*` | リポ | `pecot-board-sync.yml` の写し |
| workflow | `pecot-workflow-pecotcraft-sandbox` | `PECOT_WORKFLOW_APP_*` | リポ | 読むワークフローはまだ無い。雛形を変更した後に、`pecot-github-ops.yml`・`pecot-board-sync.yml` の写しが読む |
| attach | PAT | `PECOT_ATTACH_TOKEN` | リポ | `pecot-github-ops.yml` の写し |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN`・`PECOT_AGENT_ANTHROPIC_*` | `CLAUDE_CODE_OAUTH_TOKEN` は組織の secret で、`pecotcraft/pecot` と同じ値。`PECOT_AGENT_ANTHROPIC_*` はリポ | 配布物の写し |
| Context7 | API キー | `CONTEXT7_API_KEY` | 組織の secret で、`pecotcraft/pecot` と同じ値 | `pecot-review.yml` の写し |
| sandbox-ops | `pecot-sandbox-ops` | `PECOT_SANDBOX_OPS_APP_CLIENT_ID`・`PECOT_SANDBOX_OPS_APP_PRIVATE_KEY` | リポ | テスト環境だけの `sandbox-ops.yml` |

## 使い捨てのリポ（`pecotcraft/cuj-<Issue番号>-<乱数>`）

導入の手順をたどる確かめのために、利用者が作る App です。名前と置き場所は、決まりの 4 番・5 番の使い捨てのリポの行に従います。

| 役割 | App・PAT | 名前 | 置き場所 | 使うもの |
|:---|:---|:---|:---|:---|
| agent | `pecot-agent-cuj-<Issue番号>-<乱数>` | `PECOT_AGENT_APP_*` | リポ | 導入の手順で置いた雛形 |
| モデル | — | `CLAUDE_CODE_OAUTH_TOKEN` | 組織の secret。公開先に、使い捨てのリポを足す。消すときに外す | 導入の手順で置いた雛形 |
