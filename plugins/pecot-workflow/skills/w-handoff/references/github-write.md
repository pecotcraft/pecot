# GitHub に公式の MCP で書く

Step 2 と Step 3 で、Epic と後続の Issue にコメントを投稿するときに読む。

1. resource `pecot-template://comment/<名前>` を写して本文を書く
2. 初めて投稿するときは `add_issue_comment`、更新するときは `update_issue_comment` を使う。初めて投稿したら、結果の `id` をファイルの `comment_id` に書く

公式のツールが無い、または読み取りだけのときは、書かずに止まり、その旨を実行のログに残す。
