# レビューの指摘への対応

Step 5 で、PR に対応するレビューの指摘があるときに読む。上から順に実施する。「〜のページ」は、SKILL.md の Step 5 がリンクする references を指す。

## F-NN とスレッド ID の対応表

`get_review_comments` の結果から、先頭コメントが `**F-NN**` で始まるスレッドを拾い、F-NN ごとに次の 3 つを控える。結果が複数ページに分かれるときは、`after` に前のページの `endCursor` を渡して全ページを読む。

| 取得する項目 | 取得する値 |
|---|---|
| スレッドの ID | スレッドの `id`（`PRRT_` で始まる） |
| 解決済みか | スレッドの `is_resolved` |
| 先頭コメントの番号 | 先頭コメントの `html_url` の末尾の `#discussion_r<番号>` の番号 |

## 対応の可否の決定

採否は、main が F-NN ごとに「対応」か「対応不要」かを決め、対応を終えてから利用者に報告する。

- 既定は「対応」にする。指摘が挙げる箇所と仕様を読んで確かめてから修正する
- 「対応不要」にするのは、次のどれかに該当するときだけにする
  - 指摘が事実と違う
  - 修正すると、承認された計画や Issue の決めた仕様・挙動と食い違う
- 「対応不要」の理由には確かめた根拠（読んだコード・仕様の文・計画）を添える。理由はスレッドの返信と Declined に書く

指摘が 0 件の `review-findings` なら、`review-resolution` を 0 件の文言で投稿する。この後の修正と resolve を飛ばして、SKILL.md の Step 6 へ進む。

## 採用分を直し、main がコミット

まず、次の 2 つを実施する。

1. resource `pecot-template://comment/review-resolution` を読み、PR 宛てのテンプレートのファイルを作成する。frontmatter の `owner`・`repo`・`issue_number` には PR を指定する。Decision 節と Declined 節を埋める。

2. 対応不要の F-NN のスレッドに、理由を返信する。公式の MCP の `add_reply_to_pull_request_comment` に、対応表の先頭コメントの番号を `commentId` で渡す。`pullNumber` と `body` も渡す

採用分は main がこの PR の中で直し、1 コミットにまとめる。コミットメッセージに対応した F-NN を書く。「対応」の F-NN が無ければ「スレッドを一括 resolve」へ進む。

## シナリオのテストの再実行

修正が、計画の Rules のシナリオのテストの対象に触れるなら、main が計画の Rules のシナリオのテストを再実行する。シナリオのテストは「シナリオの実行方法」のページに従って実行する。修正が、エージェントが指示として読む文書のシナリオの対象に触れるなら、同じ参照の「エージェントの指示を変更したシナリオの実行」のとおりに、子の Claude Code をもう一度起動する。
再実行した結果で、Verified の Green と実行の項目を書き直す。コメントに分割したログは「PR に添付するログとスクリーンショット」のページの「ログ」の手順で新しいコメントに載せ、Verified のリンクを差し替える。

## スレッドを一括 resolve

次をすべて満たすスレッドを、採用分・対応不要分とも resolve する。

- 先頭コメントが `^\*\*F-\d+` に一致する
- `is_resolved` が false
- 今回の対応表に載っている

スレッドごとに、公式の MCP の `pull_request_review_write` を `method: resolve_thread` で実行し、スレッドの ID を `threadId` で渡す。

## `review-resolution` を投稿

書き始めたファイルを、テンプレートのガイドに従って仕上げて投稿する。本文はコミットの sha とコミットメッセージにある対応内容を除いた内容にする。投稿は pecot-workflow の MCP ツール `issue_comment_check` に通してから、公式の MCP の `add_issue_comment` で実施する。

対応を終えたら、チャットに `review-resolution` の本文をそのまま提示して報告する。
