---
name: release
description: |
  このリポ（pecotcraft/pecot）のプラグインを、release.yml の dry-run と本番でリリースする手順。
  Use when the user asks to release, cut a release, bump versions or publish the plugins of this repository, when a release.yml run failed, or when only the npm publish needs a retry.
  Do NOT use for writing version plans or CHANGELOG entries (follow .claude/rules/nx-release.md).
when_to_use: "リリースしたい、新しい版を出したい、release.yml の run が失敗した、npm の publish だけをやり直したい"
---

# プラグインのリリース

**dry-run の起動→案の確認と利用者の OK→本番の起動→結果の報告。**

利用者にリリースを頼まれたときに使い、Step 4 で結果を報告したら終わる。run が失敗したときと、publish だけをやり直すときは、[リリースのやり直し](references/retry.md) に従う。

このリポのリリースは、`release.yml` がランナーの上で `nx release` を動かして作る。
手元で `nx release` を打たない。CHANGELOG と version plan の書き方は `.claude/rules/nx-release.md` にある。

## 前提

- `main` に、リリースする変更の version plan（`.nx/version-plans/*.md`）がマージされている
- 前の `release.yml` の run が終わっている。同じ concurrency の group で待つ run は、後の起動に置き換えられて cancel される

## run の読み書きに使うツール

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

## 手順

### Step 1: dry-run の起動

dry-run で起動し、run の完了を待つ。

1. dry-run で起動する。`inputs` は渡さない（`dry-run` の既定は `true`）
   - 起動の結果は run の id を返さないので、`list_workflow_runs` で引く
   - 起動した時刻より後に作られ、`head_sha` が `main` の HEAD の run を選ぶ
2. `get_workflow_run` を、`status` が `completed` になるまで読み直す。間は 30 秒ほど空ける。終わったら、`list_workflow_jobs` で job `release` の結論を取る
   - `success` のときだけ、次へ進む
   - `skipped` のときは、リリースの App の Client ID の variable か ref の問題として、ユーザーに伝える
   - `failure`・`cancelled` のときは止める。preflight で止まったときは [案の確かめ方](references/plan-review.md) の「preflight と依存の監査」に、ほかは [リリースのやり直し](references/retry.md) に従う

### Step 2: 案の確認と利用者の OK

dry-run が残した案を読み、ユーザーに示す。観点は [案の確かめ方](references/plan-review.md) にある。

- 案は、artifact `release-plan` に入っている
- `nx.log` から、bump・タグ・CHANGELOG の案を読む。`summary.md` には、`nx.log` と同じ内容と、preflight の warnings と、再実行の残ったシナリオが入る
- `preflight.log` は「Run release preflight」の step の出力。`warning:` で始まる行があれば、その行と続く行をユーザーに示す
- `summary.md` の「再実行の残ったシナリオ」の節は、単位ごとに、記録の無いシナリオと、記録の後に読み込んだファイルの変わったシナリオを並べる。表示だけで、リリースは止めない
- 「求められませんでした」の行があれば、続くエラーの行の原因を直してから dry-run をやり直す
- 案が誤っていたら、本番を起動しない。plan を直す PR を出し、マージしてから dry-run をやり直す
- ユーザーの明示の OK を得るまで、次へ進まない

### Step 3: 本番の起動

1. OK の後、dry-run の run の `head_sha` を渡して本番を起動する。`inputs` は `{"dry-run": "false", "sha": "<head_sha>"}` にする
   - `sha` を渡すので、dry-run で見た案と同じ commit から、release commit・タグ・Release ができる
   - 間に `main` が進んでも、dry-run はやり直さない
2. 本番の run の完了を待つ。待ち方は Step 1 の 2 と同じで、id は Step 1 の 1 と同じ引き方で取る
   - `failure`・`cancelled` のときは、[リリースのやり直し](references/retry.md) に従う

### Step 4: 結果の報告

完了したら、発行したタグの名前・GitHub Release の URL・`main` への取り込みの結果を報告する。

- タグの名前と URL は、公式の MCP の `list_releases` で新しいものから読む
- 取り込みの結果は、artifact `release-log` の `summary.md` の `### land` の行にある
- `landed: ... (merged <SHA>)`・`landed: ... (fast-forward)`・`skipped:` のどれかを読んで、そのまま伝える
