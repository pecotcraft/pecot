# Actions で記録を取る

cuj-record の Step 2 で、Actions のワークフローで流す Scenario を選んだときに読む。

`scenario-aws-read.yml` は、`pecot-tools-aws-read.feature` のすべての Scenario を実行する。
資格情報は、ロール `pecot-scenario-aws-read-actions` を引き受けて得る。ロールに許す操作は `s3:ListAllMyBuckets` だけにする。
ワークフローは、資格情報をプロファイル `pecot` に書く。

## 手順

1. 公式の MCP の `actions_run_trigger`（`run_workflow`）で、`workflow_id` を `scenario-aws-read.yml`、`ref` を `main` にして起動する
2. `actions_list`（`list_workflow_runs`）で起動した実行を探し、`actions_get`（`get_workflow_run`）で、終わるまで読み直す
3. `actions_list`（`list_workflow_jobs`）で job の id を読み、`get_job_logs`（`return_content: true`）で job のログを読む
4. ログから `PECOT_SCENARIO_RECORD` で始まる行を探し、行の先頭の時刻と `PECOT_SCENARIO_RECORD` を外して JSON を取り出す
5. 取り出した JSON を `jq .` で整形し、`plugins/pecot-tools/cli/tests/features/runs/pecot-tools-aws-read.json` に書く
6. 記録の `commit` が、記録を取るブランチに取り込んだ `origin/main` の commit と同じことを確かめる。違えば、`origin/main` を取り込み直してから 1 に戻る

その後は Step 5 に進む。

## 実行できないとき

| ログ | 原因 | 修正方法 |
|:---|:---|:---|
| `Configure AWS credentials` の step が `Could not assume role` で失敗する | ロールの信頼の設定と、OIDC の sub が合わない | スタック `pecot-scenario-aws-read` の `SubjectPrefix` を確かめるよう、利用者に伝える。Environment `scenario-aws-read` の変数 `PECOT_SCENARIO_AWS_READ_ROLE_ARN` も確かめてもらう |
| `PECOT_SCENARIO_RECORD` の行が無く、`no record` と出る | Given の `aws sts get-caller-identity` が失敗し、記録を書く前に止まった | 失敗した step と理由を利用者に伝える |
