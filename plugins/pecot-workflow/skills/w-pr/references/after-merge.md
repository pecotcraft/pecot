# マージされた後の片付け

Step 6 で、待ち受けが `MERGED` を受けたときに読む。

## 片付け

1. 公式の MCP で次のものを読む
   - マージした PR: `pull_request_read`（`get`）。閉じる Issue は、本文の `Closes #N` などの Issue と、head ブランチの末尾の `/<番号>` の Issue
   - 閉じる Issue を待つ Issue: `issue_dependency_read`（`get_blocking`）。開いたものごとに、`issue_read`（`get`）と `issue_dependency_read`（`get_blocked_by`）で Issue と前提も読む
   - head ブランチの上にスタックした PR: `list_pull_requests`（`base` に head ブランチ、`state: open`）
2. pecot-workflow の `session_finish` に、`pr_ref: "<owner>/<repo>/<番号>"` と `reads` を渡す。警告が出たら、その文に従う
3. テスト環境のリポの clone（`${XDG_CACHE_HOME:-$HOME/.cache}/pecot/scenario/<owner>-<repo>-<Issue番号>/`）があれば、削除する

結果に `readinessChanges` があれば着手できるようになった Issue を、`restack` があればスタックし直しが要るブランチを利用者に伝える。作業は今の作業ディレクトリだけで行う。
Issue のクローズと列の移動・後続の Issue へのコメント・リモートのブランチの削除は、GitHub の側が行う。

## 試験のスレッドの確かめ

coordinator に試験のスレッドを頼んだシナリオがあるときに行う。

1. 完了の知らせを受けたら、`read_thread` で試験のスレッドのメッセージを読んで Then を確かめる
2. 結果と、根拠にしたメッセージを、マージした PR のコメントに載せる
3. coordinator に、試験のスレッドを resolve するよう頼む
