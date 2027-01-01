# マージされた後の片付け

Step 6 で、待ち受けが `MERGED` を受けたときに読む。

## 片付け

1. 公式の MCP で次のものを読む
   - マージした PR: `pull_request_read`（`get`）。閉じる Issue は、本文の `Closes #N` などの Issue と、head ブランチの末尾の `/<番号>` の Issue
   - 閉じる Issue を待つ Issue: `issue_dependency_read`（`get_blocking`）。開いたものごとに、`issue_read`（`get`）と `issue_dependency_read`（`get_blocked_by`）で Issue と前提も読む
   - 前提の Issue の PR: `closed_by_pull_requests` にある `OPEN` と `MERGED` の PR を、`pull_request_read`（`get`）で読む
   - マージした PR と前提の PR のうち、base が開発ブランチ以外のもの: base のブランチから作成された PR も読む
     - PR の一覧は、`list_pull_requests`（`head: <owner>:<base のブランチ>`、`state: all`、`perPage: 100`）で読む
   - head ブランチの上にスタックした PR: `list_pull_requests`（`base` に head ブランチ、`state: open`）
2. pecot-workflow の `session_finish` に、`pr_ref: "<owner>/<repo>/<番号>"` と `reads` を渡す。警告が出たら、その文に従う

結果に `readinessChanges` があれば着手できるようになった Issue を、`restack` があればスタックし直しが要るブランチを利用者に伝える。
Issue のクローズ・開いている Issue の列の移動・後続の Issue へのコメント・リモートのブランチの削除は、GitHub の側が行う。
In Review の列の Issue がマージで閉じられると、カードは In Review の列に残る。利用者が、そのカードを Archived の列に移動する。
