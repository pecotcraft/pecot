# マージされた後の片付け

Step 6 で、待ち受けが `MERGED` を受けたときに読む。

Epic と後続の Issue へのコメントは引き継ぎのワークフロー（`pecot-handoff.yml`）が書く。
閉じる Issue のクローズと、待つ Issue の列の移動は、マージで起動する `pecot-board-sync.yml` が行う。マージした PR の head ブランチはリポの「head ブランチを自動で消す」の設定で GitHub が削除する。

## 片付け

1. 公式の MCP で、片付けの判定に要るものを読む
   - マージした PR を `pull_request_read`（`get`）で読む
   - PR が閉じる Issue を特定する。本文の閉じるキーワード（`Closes #N` など）の Issue と、head ブランチの名前の末尾の `/<番号>` の Issue が対象になる
   - 閉じる Issue ごとに、それを待つ Issue を `issue_dependency_read`（`get_blocking`）で読む
   - 待つ Issue のうち開いたものごとに、`issue_read`（`get`）と `issue_dependency_read`（`get_blocked_by`）で、その Issue と前提を読む
   - head ブランチの上にスタックした PR を、`list_pull_requests`（`base` に head ブランチ、`state: open`）で読む
2. pecot-workflow の MCP ツール `session_finish` に、`pr_ref: "<owner>/<repo>/<番号>"` と、1 で読んだ `reads` を渡して、手元を片付ける
3. シナリオの実行のためにテスト環境のリポの clone を作成していれば、そのディレクトリを削除する。場所は `${XDG_CACHE_HOME:-$HOME/.cache}/pecot/scenario/<owner>-<repo>-<Issue番号>/` になる。`<Issue番号>` は 1 で特定した閉じる Issue にする

警告が出たら、その文に従って手で対応する。
リモートのブランチの削除は GitHub の側で行う。リポの「head ブランチを自動で消す」の設定が無ければ、GitHub の画面で削除する。

結果に判定の変化（`readinessChanges`）があれば、着手できるようになった Issue を利用者に伝える。
子ブランチ（`restack`）があれば、そのブランチの作業ディレクトリでスタックし直しが要ることを利用者に伝える。作業は今の作業ディレクトリだけで行う。

## 試験のスレッドの確かめ

coordinator に試験のスレッドを頼んだシナリオがあるときに行う。

1. coordinator から試験のスレッドの完了の知らせを受けたら、スレッドを読むツール（`read_thread`）で、試験のスレッドのメッセージを読む
2. 読んだメッセージで Then を確かめ、結果と、Then の根拠にしたメッセージを、マージした PR のコメントに載せる
3. coordinator に、試験のスレッドを resolve するよう頼む
