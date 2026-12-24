# run の読み書きに使うツール

Step 1〜Step 4 で、run を起動するとき・完了を待つとき・結果と artifact を読むときに読む。

run の起動・待ち・結果は、公式の MCP の Actions のツールで読む。

| 読み書きするもの | 公式のツール |
|---|---|
| 起動 | `actions_run_trigger`（`run_workflow`。`workflow_id: "release.yml"`・`ref: "main"`） |
| 起動した run | `actions_list`（`list_workflow_runs`。`resource_id: "release.yml"`、`workflow_runs_filter` の `event: "workflow_dispatch"`） |
| run の状態と結論・`head_sha` | `actions_get`（`get_workflow_run`） |
| job の結論 | `actions_list`（`list_workflow_jobs`） |
| artifact | `actions_list`（`list_workflow_run_artifacts`）で id を取り、`actions_get`（`download_workflow_run_artifact`）で一時の URL を取る |

artifact は、一時の URL から `.pecot/work/<Issue番号>/` に落として展開する。URL はすぐ切れるので、取ったらすぐ落とす。

```bash
curl -sSL -o .pecot/work/<Issue番号>/<artifact名>.zip '<download_url>' && unzip -o -q .pecot/work/<Issue番号>/<artifact名>.zip -d .pecot/work/<Issue番号>/<artifact名>
```
