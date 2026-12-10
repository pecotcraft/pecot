# Actions のワークフローによる記録の作成

cuj-record の Step 2 で、Actions のワークフローで流す Scenario を選んだときに読む。

`scenario-aws-read.yml` は、`pecot-tools-aws-read.feature` のすべての Scenario を実行する。
資格情報はロール `pecot-scenario-aws-read-actions` を引き受けて得る。ロールが許可する操作は `s3:ListAllMyBuckets` だけにする。
ワークフローは資格情報をプロファイル `pecot` に保存する。

## 手順

1. 公式の MCP の `actions_run_trigger`（`run_workflow`）でワークフローを起動する。`workflow_id` は `scenario-aws-read.yml`、`ref` は `main` にする
2. `actions_list`（`list_workflow_runs`）で、1 で起動したワークフローの実行を探す。`actions_get`（`get_workflow_run`）で、実行が完了するまで状態を読み直す
3. `actions_list`（`list_workflow_jobs`）で job の id を読み、`get_job_logs`（`return_content: true`）で job のログを読む
4. ログから `PECOT_SCENARIO_RECORD` で始まる行を探し、行の先頭の時刻と `PECOT_SCENARIO_RECORD` を外して JSON を取り出す
5. 取り出した JSON を `jq .` で整形し、`plugins/pecot-tools/cli/tests/features/runs/pecot-tools-aws-read.json` に保存する
6. 記録の `commit` が記録を作成するブランチに取り込んだ `origin/main` の commit と同じことを確かめる。違えば、`origin/main` を取り込み直してから 1 に戻る

その後は Step 5 に進む。

## ワークフローが失敗したとき

| ログ | 原因 | 修正方法 |
|:---|:---|:---|
| `Configure AWS credentials` の step が `Could not assume role` で失敗する | ロールの信頼の設定と、OIDC の sub が合わない | スタック `pecot-scenario-aws-read` の `SubjectPrefix` を確かめるよう、利用者に依頼する。Environment `scenario-aws-read` の変数 `PECOT_SCENARIO_AWS_READ_ROLE_ARN` も確かめてもらう |
| `no record` のエラー | Given の `aws sts get-caller-identity` が失敗し、記録をファイルに保存する前に Scenario が止まった | Scenario で失敗した step と、その理由を利用者に報告する |
