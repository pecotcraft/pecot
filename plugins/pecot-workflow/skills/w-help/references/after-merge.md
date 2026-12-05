# マージされた後の片付け

PR がマージされた後に、手元を片付ける手順。w-pr の Step 6 で待ち受けが `MERGED` を受けたときと、w-active・w-quick・w-breakdown で `session_start` の結果に `leftovers` があったときに読む。

Epic と後続の Issue へのコメントは、セッションでは書かない。引き継ぎのワークフロー（`pecot-handoff.yml`）が書く。
閉じる Issue のクローズと、待つ Issue の列の移動は、マージで動く `pecot-board-sync.yml` が行う。マージした PR の head ブランチは、リポの「head ブランチを自動で消す」の設定で GitHub が削除する。

## 片付け

1. 公式の MCP で、片付けの判定に要るものを読む
   - マージした PR を `pull_request_read`（`get`）で読む
   - PR が閉じる Issue を求める。本文の閉じるキーワード（`Closes #N` など）の Issue と、head ブランチの名前の末尾の `/<番号>` の Issue が当たる
   - 閉じる Issue ごとに、それを待つ Issue を `issue_dependency_read`（`get_blocking`）で読む
   - 待つ Issue のうち開いたものごとに、`issue_read`（`get`）と `issue_dependency_read`（`get_blocked_by`）で、その Issue と前提を読む
   - head ブランチの上にスタックした PR を、`list_pull_requests`（`base` に head ブランチ、`state: open`）で読む
2. pecot-workflow の MCP ツール `session_finish` に、`pr_ref: "<owner>/<repo>/<番号>"` と、読んだ結果（`reads`）を渡して、手元を片付ける

警告が出たら、その文に従って手で対応する。
リモートのブランチは消さない。リポの「head ブランチを自動で消す」の設定が無ければ、GitHub の画面で消す。

結果に判定の変化（`readinessChanges`）があれば、着手できるようになった Issue を利用者に伝える。
子ブランチ（`restack`）があれば、そのブランチの作業ディレクトリでスタックし直しが要ることを利用者に伝える。ほかの作業ディレクトリには入らない。
