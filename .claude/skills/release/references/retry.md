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

## システム統合テストの確認の失敗

main のシステム統合テスト（`system-integration.yml`）が成功していないと、本番は step「Check system integration tests」で失敗する。タグと commit は残らない。
この step のエラーに応じて、次のとおりに対応する。

- `システム統合テストが終了していません` のとき: `system-integration.yml` の run の完了を待つ。成功したら、同じ `sha` で本番を起動し直す
- `最新の実行が成功していません` のとき: エラーに表示された URL の run のログで、失敗したテストを確認する
  - 基盤・ネットワークの一時的な失敗のとき: 失敗した job を `actions_run_trigger` の `rerun_failed_jobs` で再実行する。成功したら、同じ `sha` で本番を起動し直す
  - 修正が必要なとき: 修正する PR のマージの後に、`system-integration.yml` の run の成功を確認し、dry-run からやり直す
- `実行の一覧を取得できませんでした` のとき: 同じ `sha` で本番を起動し直す

## 本番の run の、push の前の失敗

push の前なので、タグと commit は残らない。原因で分ける。

- 直すのに PR のマージが要るとき: マージしてから、dry-run からやり直す。本番には、新しい run の `head_sha` を使う
- 基盤・ネットワークの一時的な失敗のとき: 同じ `sha` で本番を起動し直す

## publish だけの失敗

リリースは成立している。nx が失敗しても `release-land.sh` が `main` への取り込みを済ませるので、`release.yml` は起動し直さない。

`pecot-visual`・`pecot-tools`・`pecot-workflow` のタグのうち、npm への公開が完了していないタグごとに、次の手順を実行する。npm に公開するプラグインは、この 3 つだけとする。

1. タグの Release と、Release に添付された tgz の名前を確認する

   ```bash
   gh api repos/pecotcraft/pecot/releases/tags/<tag> --jq '.assets[].name | select(endswith(".tgz"))'
   ```

2. 結果に応じて、次の表のとおりに対応する。ワークフローは、公式の MCP の `actions_run_trigger` の `run_workflow` で起動する

   | 結果 | 対応 |
   |:---|:---|
   | tgz の名前が表示される | `workflow_id: "publish-npm.yml"`・`ref: "<tag>"`・`inputs: {"tag": "<tag>"}` で起動する |
   | 何も表示されない | `workflow_id: "attach-mcp-tgz.yml"`・`ref: "main"`・`inputs: {"tag": "<tag>"}` で起動する |
   | 404 で失敗する | 下の「Release を作ってもらう」に従う |

3. ワークフローの run の完了を待つ。`attach-mcp-tgz.yml` の run が失敗したときは、下の「`attach-mcp-tgz.yml` の失敗」に従う

`publish-npm.yml` は Release の tgz を npm に公開するだけで、tgz を作成しない。
`attach-mcp-tgz.yml` は、タグの commit から作成した tgz を Release に添付し、`publish-npm.yml` も起動する。
どちらも、公開済みのバージョンを指定すると、npm への公開を省略して成功で終了する。

### Release を作ってもらう

Release は、ユーザーに作ってもらう。公式の MCP の Release のツールは読むだけで、エージェントには作る手段が無い。

1. タグの名前と、その版の CHANGELOG の節を、ユーザーに示す。節は、その project の `CHANGELOG.md` から、タグの commit の時点のものを読む
2. ユーザーに、次のどちらかで作ってもらう
   - GitHub の画面の「Draft a new release」で、今あるタグを選び、CHANGELOG の節を本文に貼る
   - 端末で、節を書いたファイルを渡して `gh release create <tag> --verify-tag --notes-file <ファイル>` を打つ
3. ユーザーが Release を作成したら、「publish だけの失敗」の 1 に戻る。画面や端末で作成した Release には tgz が無いので、`attach-mcp-tgz.yml` を起動する

### `attach-mcp-tgz.yml` の失敗

ログを「やり直しの前に」の方法で読み、原因に応じて次のとおりに対応する。

- ログに `ERROR: … high 以上の脆弱なパッケージ` の行があるとき: 続く行にある依存の名前と脆弱性をユーザーに提示し、脆弱性を修正した新しいバージョンのリリースを案内する。同梱する依存はタグの commit で決まるので、同じタグで起動し直さない
- 基盤・ネットワークの一時的な失敗のとき: 同じ引数で起動し直す。ログに `監査未実施のため中止` の行があるときも、npm のレジストリに接続できなかったのであれば、起動し直す

## push の後の 401

App のトークンは 1 時間で切れる。
push の後の Release の作成や publish の起動で 401 になっても、タグと release commit は残る。

- land のログに `landed:` の行があれば、`main` への取り込みも済んでいる。「publish だけの失敗」の 1 から進める
- land も 401 で止まったときは、下の「land で止まった」に従う

## land で止まった

ログに `error:` の行があるときに当たる。衝突・上限の超過・ruleset や認証の拒否・App の `workflows` の権限での拒否が原因になる。

- nx が成功していれば、タグと GitHub Release はできていて、一時ブランチ `release/run-<run_id>-<run_attempt>` が残っている
- nx も失敗したときは、Release ができているとは限らない。公式の MCP の `list_releases` で確かめる
- `release.yml` を起動し直さない。Re-run もしない。同じ版のタグが重複して止まる
- `main` への取り込みは、ユーザーに頼む。エージェントは `main` へ push しない
- `error:` の行と、一時ブランチの名前を、ユーザーに伝える
- `main` への取り込みが完了した後に、npm への公開が完了していないタグがあれば、「publish だけの失敗」の 1 から進める

取り込み方は、次のとおり。

- 1 番目の親を最新の `main` にして、一時ブランチを `--no-ff` で merge する
- 件名は `chore(release): merge main into <release commit の件名から chore(release): を除いたもの>` にする
- bypass を持つ人が push する
- PR の squash・rebase はしない。タグの commit が `main` から届かなくなり、次のリリースが前回のタグを見失う

## land のログが無く、一時ブランチが残っている

`ls-remote` の失敗などで、land が動かなかったときに当たる。
`git ls-remote origin 'refs/heads/release/run-*'` で、一時ブランチの有無を確かめる。
あれば、「land で止まった」と同じ取り込みを、ユーザーに頼む。
