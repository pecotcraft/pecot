# リリースのやり直し

Step 1・3 で run が失敗したときと、publish だけが失敗したときに読む。

## publish の扱い

`release.yml` は、`nx release` の publish の段を通す。
publish target は、MCP サーバの tgz を Release に添え、npm への publish のワークフロー（`publish-npm.yml`）を起動する。
dry-run でも、publish target のコマンドは動く。Release への添付とワークフローの起動は、表示だけになる。
npm への publish の決まりは `.claude/rules/npm-publish.md` にある。

## やり直しの前に

ランナーが失敗したときは、手元の `nx release` に戻らない。
失敗の理由は、失敗した job のログで確かめる。ログは、公式の MCP の `get_job_logs` で読む。引数は `run_id` と `failed_only: true`・`return_content: true` にする。

## dry-run の run の失敗

原因を直してから、`release.yml` を dry-run で起動し直す。

## 本番の run の、push の前の失敗

push の前なので、タグと commit は残らない。原因で分ける。

- 直すのに PR のマージが要るとき: マージしてから、dry-run からやり直す。本番には、新しい run の `head_sha` を使う
- 基盤・ネットワークの一時的な失敗のとき: 同じ `sha` で本番を起動し直す

## publish だけの失敗

リリースは成立している。nx が失敗しても `release-land.sh` が `main` への取り込みを済ませるので、`release.yml` は起動し直さない。

1. Release があるかを、公式の MCP の `get_release_by_tag` で確かめる。無ければ、下の「Release を作ってもらう」に従う
2. publish だけをやり直す。公式の MCP の `actions_run_trigger` の `run_workflow` で起動する
   - 引数は `workflow_id: "publish-npm.yml"`・`ref: "<tag>"`・`inputs: {"tag": "<tag>"}` にする

publish target は、HEAD のタグで冪等かを決める。Release に同じ名前の tgz があれば上書きし、公開済みの版は既出として成功で終える。

### Release を作ってもらう

Release は、ユーザーに作ってもらう。公式の MCP の Release のツールは読むだけで、エージェントには作る手段が無い。

1. タグの名前と、その版の CHANGELOG の節を、ユーザーに示す。節は、その project の `CHANGELOG.md` から、タグの commit の時点のものを読む
2. ユーザーに、次のどちらかで作ってもらう
   - GitHub の画面の「Draft a new release」で、今あるタグを選び、CHANGELOG の節を本文に貼る
   - 端末で、節を書いたファイルを渡して `gh release create <tag> --verify-tag --notes-file <ファイル>` を打つ
3. `get_release_by_tag` で Release ができたことを確かめてから、publish の起動へ進む

## push の後の 401

App のトークンは 1 時間で切れる。
push の後の Release の作成や publish の起動で 401 になっても、タグと release commit は残る。

- land のログに `landed:` の行があれば、`main` への取り込みも済んでいる。「publish だけの失敗」と同じにやり直す
- land も 401 で止まったときは、下の「land で止まった」に従う

## land で止まった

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

## land のログが無く、一時ブランチが残っている

`ls-remote` の失敗などで、land が動かなかったときに当たる。
`git ls-remote origin 'refs/heads/release/run-*'` で、一時ブランチの有無を確かめる。
あれば、「land で止まった」と同じ取り込みを、ユーザーに頼む。
