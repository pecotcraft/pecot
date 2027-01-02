# マージされた後の片付け

Step 6 で、待ち受けが `MERGED` を受けたときに読む。

## 片付け

1. 公式の MCP で次の 2 つを読む
   - マージされた PR: `pull_request_read`（`get`）
   - 同じリポジトリの、開いている PR の一覧: `list_pull_requests`（`state: open`、`perPage: 100`）。結果が 100 件のときは、次のページも読む
2. pecot-workflow の `session_finish` に、`pr_ref: "<owner>/<repo>/<番号>"` と、次の `reads` を指定する
   - `reads.pull_request`: マージされた PR の読み取りの結果
   - `reads.open_pull_requests`: PR の一覧の結果を、ページごとの要素にした配列。1 ページだけでも配列にする
3. `session_finish` の結果に次の項目があれば、利用者に報告する
   - 片付けを完了できない理由の `warnings`: 完了していない内容（手元に残ったブランチ、開発ブランチに取り込んでいない変更など）、その理由、対処方法
   - `restack`: スタックし直しが必要なブランチ

Issue のクローズ・開いている Issue の列の移動・後続の Issue へのコメント・リモートのブランチの削除は、GitHub の側が行う。
In Review の列の Issue がマージで閉じられると、カードは In Review の列に残る。利用者が、そのカードを Archived の列に移動する。
