---
paths:
  - ".github/workflows/release.yml"
  - ".githooks/scripts/release-land.sh"
---

# リリースの手順とやり直し

このリポのリリースは、`release.yml` がランナーの上で `nx release` を動かして作る。
手元で `nx release` を打たない。CHANGELOG と version plan の書き方は `nx-release.md` にある。

## 前提

- `main` に、リリースする変更の version plan（`.nx/version-plans/*.md`）がマージされている
- 前の `release.yml` の run が終わっている。同じ concurrency の group で待つ run は、後の起動に置き換えられて cancel される

## 手順

dry-run で案を見て、ユーザーの OK を得てから、本番を起動する。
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

1. dry-run で起動する。`inputs` は渡さない（`dry-run` の既定は `true`）
   - 起動の結果は run の id を返さないので、`list_workflow_runs` で引く
   - 起動した時刻より後に作られ、`head_sha` が `main` の HEAD の run を選ぶ
2. `get_workflow_run` を、`status` が `completed` になるまで読み直す。間は 30 秒ほど空ける。終わったら、`list_workflow_jobs` で job `release` の結論を取る
   - `success` のときだけ、次へ進む
   - `skipped` のときは、リリースの App の Client ID の variable か ref の問題として、ユーザーに伝える
   - `failure`・`cancelled` のときは止めて、下の「やり直し」に従う
3. dry-run が残した案を読み、ユーザーに示す。観点は下の「案の確かめ方」にある
   - 案は、artifact `release-plan` に入っている
   - `nx.log` から、bump・タグ・CHANGELOG の案を読む。`summary.md` には、`nx.log` と同じ内容と、preflight の warnings と、再実行の残ったシナリオが入る
   - `preflight.log` は「Run release preflight」の step の出力。`warning:` で始まる行があれば、その行と続く行をユーザーに示す
   - `summary.md` の「再実行の残ったシナリオ」の節は、単位ごとに、記録の無いシナリオと、記録の後に読み込んだファイルの変わったシナリオを並べる。表示だけで、リリースは止めない
   - 節にシナリオが並んでいたら、本番の前に、そのシナリオを `pnpm exec nx run <project>:test-features-system` で実行して記録を取る
   - 記録の PR をマージしてから、dry-run をやり直す。`@eval` の無いシナリオの記録の取り方は `cuj-record` スキル
   - 「求められませんでした」の行があれば、続くエラーの行の原因を直してから dry-run をやり直す
   - 案が誤っていたら、本番を起動しない。plan を直す PR を出し、マージしてから dry-run をやり直す
   - ユーザーの明示の OK を得るまで、次へ進まない
4. OK の後、dry-run の run の `head_sha` を渡して本番を起動する。`inputs` は `{"dry-run": "false", "sha": "<head_sha>"}` にする
   - `sha` を渡すので、dry-run で見た案と同じ commit から、release commit・タグ・Release ができる
   - 間に `main` が進んでも、dry-run はやり直さない
5. 本番の run の完了を待つ。待ち方は 2 と同じで、id は 1 と同じ引き方で取る
6. 完了したら、発行したタグの名前・GitHub Release の URL・`main` への取り込みの結果を報告する
   - タグの名前と URL は、公式の MCP の `list_releases` で新しいものから読む
   - 取り込みの結果は、artifact `release-log` の `summary.md` の `### land` の行にある
   - `landed: ... (merged <SHA>)`・`landed: ... (fast-forward)`・`skipped:` のどれかを読んで、そのまま伝える

## 案の確かめ方

dry-run の出力から次を拾い、ユーザーに示す。

- project ごとの、今の版と新しい版
- plan ごとの bump の種類（`patch`・`minor`・`major`）と、plan のファイル名

次の点を確かめる。

- 外に影響の無い変更が、`major` になっていないか。使われていない機能の削除・内部に閉じた変更・文書の追加が当たる
- 後方互換のある追加が、`major` になっていないか
- 不具合の修正だけなのに、`minor` 以上になっていないか

過去の #205 では、機能の削除を `major` の plan のまま流し、`1.0.0` から `2.0.0` に上げすぎた。
削除でも、使われていない機能や内部だけの機能なら `patch` が合う。

## preflight と依存の監査

「Run release preflight」の step は、`release-check` の action で、open の alert を確かめる。

- Dependabot の open の alert は、件数・最も高い severity・一覧の URL を警告に出すだけで、止めない。一覧を取得できないときも警告にとどめる
- `warning: could not check Dependabot alerts` が出たときは、App の権限とトークンを、ユーザーに確かめてもらう。要る権限は Dependabot alerts の read
- code scanning・secret scanning の open の alert があるときと、その一覧を取得できないときは、止まる
  - alert は、解消（fixed）か理由付きの dismiss で 0 件にして、dry-run をやり直す
  - 一覧を取得できないときは、トークンと権限を直して、dry-run をやり直す

pecot-visual の version を作る前に、依存の監査が動く。dry-run でも実際に動く。

- 対象は、配布ツリー（`@pecot/visual-mcp`）と永続層の 2 つ
- どちらかで high 以上の脆弱性を検出したときと、監査の結果を得られなかったときは、version の前で止まる。commit・タグ・push はできない
- high 以上でも止めない advisory は、`plugins/pecot-visual/scripts/release/audit-exceptions.json` に並べている
  - 期限で失効しないので、リリースのたびに各項目の `reevaluate` を読む
  - 上流に修正版が出ていれば、依存を上げて項目を消す

## publish の扱い

`release.yml` は、`nx release` の publish の段を通す。
publish target は、MCP サーバの tgz を Release に添え、npm への publish のワークフロー（`publish-npm.yml`）を起動する。
dry-run でも、publish target のコマンドは動く。Release への添付とワークフローの起動は、表示だけになる。
npm への publish の決まりは `npm-publish.md` にある。

## やり直し

ランナーが失敗したときは、手元の `nx release` に戻らない。
失敗の理由は、失敗した job のログで確かめる。ログは、公式の MCP の `get_job_logs` で読む。引数は `run_id` と `failed_only: true`・`return_content: true` にする。

### dry-run の run の失敗

原因を直してから、`release.yml` を dry-run で起動し直す。
原因の 1 つは preflight の失敗で、上の「preflight と依存の監査」に従う。

### 本番の run の、push の前の失敗

push の前なので、タグと commit は残らない。原因で分ける。

- 直すのに PR のマージが要るとき: マージしてから、dry-run からやり直す。本番には、新しい run の `head_sha` を使う
- 基盤・ネットワークの一時的な失敗のとき: 同じ `sha` で本番を起動し直す

### publish だけの失敗

リリースは成立している。nx が失敗しても `release-land.sh` が `main` への取り込みを済ませるので、`release.yml` は起動し直さない。

1. Release があるかを、公式の MCP の `get_release_by_tag` で確かめる。無ければ、下の「Release を作ってもらう」に従う
2. publish だけをやり直す。公式の MCP の `actions_run_trigger` の `run_workflow` で起動する
   - 引数は `workflow_id: "publish-npm.yml"`・`ref: "<tag>"`・`inputs: {"tag": "<tag>"}` にする

publish target は、HEAD のタグで冪等かを決める。Release に同じ名前の tgz があれば上書きし、公開済みの版は既出として成功で終える。

#### Release を作ってもらう

Release は、ユーザーに作ってもらう。公式の MCP の Release のツールは読むだけで、エージェントには作る手段が無い。

1. タグの名前と、その版の CHANGELOG の節を、ユーザーに示す。節は、その project の `CHANGELOG.md` から、タグの commit の時点のものを読む
2. ユーザーに、次のどちらかで作ってもらう
   - GitHub の画面の「Draft a new release」で、今あるタグを選び、CHANGELOG の節を本文に貼る
   - 端末で、節を書いたファイルを渡して `gh release create <tag> --verify-tag --notes-file <ファイル>` を打つ
3. `get_release_by_tag` で Release ができたことを確かめてから、publish の起動へ進む

### push の後の 401

App のトークンは 1 時間で切れる。
push の後の Release の作成や publish の起動で 401 になっても、タグと release commit は残る。

- land のログに `landed:` の行があれば、`main` への取り込みも済んでいる。「publish だけの失敗」と同じにやり直す
- land も 401 で止まったときは、下の「land で止まった」に従う

### land で止まった

ログに `error:` の行があるときに当たる。衝突・上限の超過・ruleset や認証の拒否・App の `workflows` の権限での拒否が原因になる。

- nx が成功していれば、タグと GitHub Release はできていて、一時ブランチ `release/run-<run_id>-<run_attempt>` が残っている
- nx も失敗したときは、Release ができているとは限らない。公式の MCP の `list_releases` で確かめる
- `release.yml` を起動し直さない。Re-run もしない。同じ版のタグが重複して止まる
- `main` への取り込みは、ユーザーに頼む。エージェントは `main` へ push しない
- `error:` の行と、一時ブランチの名前を、ユーザーに伝える

取り込み方は、次のとおり。

- 1 番目の親を最新の `main` にして、一時ブランチを `--no-ff` で merge する
- 件名は `chore(release): merge main into <release commit の件名から chore(release): を除いたもの>` にする
- bypass を持つ人が push する
- PR の squash・rebase はしない。タグの commit が `main` から届かなくなり、次のリリースが前回のタグを見失う

### land のログが無く、一時ブランチが残っている

`ls-remote` の失敗などで、land が動かなかったときに当たる。
`git ls-remote origin 'refs/heads/release/run-*'` で、一時ブランチの有無を確かめる。
あれば、「land で止まった」と同じ取り込みを、ユーザーに頼む。
