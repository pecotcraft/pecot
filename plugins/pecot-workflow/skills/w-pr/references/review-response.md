# レビューの指摘への対応

Step 5 で、PR に対応するレビューの指摘があるときに、上から順に実施する。

1. 先頭コメントが `**F-NN**` で始まる未解決のスレッドごとに、スレッドの `id` と、先頭コメントの番号（`html_url` の末尾の `#discussion_r<番号>`）を控える。`get_review_comments` は全ページを読む
2. F-NN ごとに、指摘の箇所と仕様を読み、「対応」か「対応不要」かを決める。利用者には聞かず、対応を終えてから報告する
   - 「対応不要」にするのは、指摘が事実と違うときと、直すと承認された計画や Issue の決めた仕様と食い違うときだけにする
3. 「対応」の指摘を直し、1 コミットにまとめる。コミットメッセージに F-NN を書く
4. 修正が計画のシナリオの対象に触れるなら、前と同じ方法でシナリオを確かめ直し、Verified の結果を書き直す
5. 「対応不要」のスレッドに、理由と確かめた根拠を返信する。`add_reply_to_pull_request_comment` に、先頭コメントの番号を `commentId` で渡す
6. 1 のスレッドを、対応・対応不要とも resolve する。`pull_request_review_write`（`method: resolve_thread`）に、スレッドの `id` を `threadId` で渡す
7. resource `pecot-template://comment/review-resolution` のガイドに従って本文を書く。公式の MCP の `add_issue_comment` で PR に投稿する。返信には、投稿したコメントへのリンクだけを書く

指摘が 0 件の `review-findings` なら、7 だけを行う。
