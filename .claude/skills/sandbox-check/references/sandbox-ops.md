# sandbox-ops での比較と片付け

Step 1 で設定を比べるときと、Step 6 で片付けるときに読む。テスト環境の設定やワークフローの写しを変更するときにも読む。

- [起動と結果の読み方](#起動と結果の読み方)
- [ずれの修正](#ずれの修正)
- [ワークフローの写しの更新](#ワークフローの写しの更新)
- [テスト環境の設定の変更](#テスト環境の設定の変更)

## 起動と結果の読み方

比べる（`sandbox-diff.sh`）のも片付ける（`sandbox-sweep.sh`）のも、テスト環境のリポの `.github/workflows/sandbox-ops.yml` が動かす。
ワークフローは、このリポの `pecot-ref` の版を checkout して、スクリプトを動かす。公式の MCP の Actions のツールで起動し、job のログで結果を読む。

1. `request_id` を決める。`<Issue番号>-<乱数>` のように、同じ operation を何度起動しても見分けられる値にする
2. `actions_run_trigger`（`run_workflow`）で起動する。`owner` は `pecotcraft`、`repo` は `pecot-sandbox`、`workflow_id` は `sandbox-ops.yml`、`ref` は `main` にする。
   `pecot-ref` は、動かすスクリプトのこのリポの版で、省くと `main` になる。直しているスクリプトを確かめるときは、そのブランチを渡す

   | operation | `inputs` |
   |:---|:---|
   | 比べる | `{"operation":"diff","request_id":"<request_id>"}` |
   | 片付けの対象を読む | `{"operation":"sweep","issue":"<Issue番号>","dry-run":"true","request_id":"<request_id>"}` |
   | 片付ける | `{"operation":"sweep","issue":"<Issue番号>","dry-run":"false","request_id":"<request_id>"}` |

3. `actions_list`（`list_workflow_runs`）で、実行の名前が `sandbox-ops <operation> <request_id>` のものを探す
4. `actions_get`（`get_workflow_run`）で、完了するまで 30 秒以上の間隔で読み直す
5. `get_job_logs` で、operation と同じ名前の job のログを読む

| 実行の結果 | ログ | 読み方 |
|:---|:---|:---|
| `success`（diff） | `ずれは 0 件` | ずれは無い |
| `failure`（diff） | `ずれは N 件` と、項目ごとの `このリポ:`・`テスト環境:` の行 | 「ずれの修正」の表で直し、もう一度比べる |
| `failure`（diff・sweep） | `error:` で始まる行 | 読めなかった先と理由が出る。権限の不足なら、App の権限と token の `permission-` の入力を確かめる |
| `success`（sweep） | 片付けた（`dry-run` では片付ける予定の）PR・ブランチ・Issue・カード・ボード・リリースの行 | `dry-run` で対象を確かめてから、`false` で起動し直す |
| `skipped` | — | 変数 `PECOT_SANDBOX_OPS_APP_CLIENT_ID` が空。テスト環境のリポの Settings の Variables を確かめる |

token は、テスト環境のリポだけに入れた App `pecot-sandbox-ops` で作る。このリポは公開されているので、同じ token で読める。マージの設定は GraphQL で読む。

テスト環境の `sandbox-ops.yml` の元は、このリポの `tools/ci/src/sandbox-ops.yml` にある。`sandbox-ops.yml` を修正するときは、このファイルを修正する。マージの後に、「ワークフローの写しの更新」の仕組みがテスト環境の `sandbox-ops.yml` を更新する。

## ずれの修正

diff のログの項目の名前で、直し方が決まる。直したら、もう一度 diff で比べる。

| 項目 | 直し方 |
|:---|:---|
| `merge-settings / <鍵>` | 利用者がテスト環境の [Settings の General](https://github.com/pecotcraft/pecot-sandbox/settings) の Pull Requests で、このリポと同じ値にする |
| `ruleset <名前>`・`ruleset <名前> / <鍵>` | 利用者がテスト環境の [Settings の Rules](https://github.com/pecotcraft/pecot-sandbox/settings/rules) で、このリポの同じ名前の ruleset と同じ形にする |
| `board-fields / <欄>` | `projects_list`（`list_project_fields`）で 3 番の欄を読み、`project_check` を通す。そのうえで、テスト環境の `pecot-github-ops.yml` の `project-fields` で直す。起動の形は `plugins/pecot-workflow/skills/w-backlog/references/github-operations.md` の「Actions でボードの欄を変更する」 |
| `config-file`・`config-options / <欄>` | テスト環境の `.pecot/config/` の設定ファイルを直す PR を、SKILL.md の Step 4・5 で作る。エージェントが `gh pr merge <番号> -R pecotcraft/pecot-sandbox` で merge queue に入れる |
| `workflows / <ファイル>` | 「ワークフローの写しの更新」の手順で、テスト環境の写しをこのリポの `main` の中身に更新する |

## ワークフローの写しの更新

`tools/ci/bin/sandbox-workflows-sync.sh` が、テスト環境の `main` の次の 5 つを、このリポの `main` の中身に更新する。

- 写し 4 つ（`pecot-board-sync.yml`・`pecot-github-ops.yml`・`pecot-handoff.yml`・`pecot-review.yml`）
- `sandbox-ops.yml`

写しの元は、`plugins/pecot-workflow/cli/workflows/` にある。
スクリプトは、pecot の action の呼び方だけを `pecotcraft/pecot/packages/pecot-actions/<処理>@main` に置き換える。

| テスト環境 | 写しを更新する時点 | 手で更新する方法 |
|:---|:---|:---|
| `pecotcraft/pecot-sandbox` | このリポの `main` に、写しの元か `tools/ci/src/sandbox-ops.yml` を変更する commit が push された時点。このリポの `sandbox-workflows-sync.yml` が更新する | `actions_run_trigger`（`run_workflow`）で、`pecotcraft/pecot` の `sandbox-workflows-sync.yml` を `ref` を `main` にして起動する |

`pecotcraft/pecot-sandbox` の写しを確かめのために一時的に置き換えている間に、写しの元を変更する PR がこのリポでマージされると、写しは `main` の中身に戻る。
そのため、確かめの結果を読む前に、テスト環境の `main` の写しが自分の置き換えた中身のままかを確認する。

## テスト環境の設定の変更

- `sandbox-diff.sh` で比べない項目を足すときは、`sandbox-diff-items.json` と spec の表を同じ変更で直す。
- このリポの ruleset・ボードの決まりを変えるときは、テスト環境を先に変える。逆にすると、確かめた結果がこのリポで再現しない。
- ワークフローの写しは、「ワークフローの写しの更新」の仕組みが、このリポの `main` の中身に更新する。
- 必須のチェックを足すときは、テスト環境の `ci.yml`・`codeql.yml` に、同じ名前のジョブを先に足す。テスト環境のこの 2 つは、チェックの名前を出すだけのスタブにしている。
- `sandbox-diff.sh` は、この 2 つの有無だけを比べ、ジョブの名前は比べない。
