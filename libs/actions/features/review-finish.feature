Feature: review finish

  PR のレビューが停止するか、指摘の一覧を投稿せずに終了すると、PR にコメントする action です。pecot-review.yml が、レビューの後に使用します。

  @req-review-finish-001
  Rule: `review-finish` は、もし自動レビューが指摘の一覧を投稿せずに成功で終了したなら、指摘の一覧が無いことを PR にコメントする

    @system @scenario-review-finish-001
    Scenario: 自動レビューが「どちらで進めますか」と質問して終了すると、「自動レビューが指摘の一覧を投稿せずに終了した」と PR にコメントする
      Given レビューの結果の無い PR がある
      When 自動レビューが、指摘を投稿せずに「どちらで進めますか」と質問して終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了した」というコメントが、PR に投稿される
      And コメントに、commit の push か `@pecotbot review` のコメントで、もう一度レビューできることが表示される

    @system @scenario-review-finish-002
    Scenario: 自動レビューが 1 件の指摘を行へのコメントだけで投稿して終了すると、指摘が行へのコメントだけにあることを PR にコメントする
      Given 自動レビューが、PR の行に 1 件の指摘をコメントした
      When 自動レビューが、指摘の一覧を投稿せずに終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了した」というコメントが、PR に投稿される
      And コメントに、指摘が行へのコメントだけに投稿されていることが表示される

    @system @scenario-review-finish-003
    Scenario: 1 回目の指摘の一覧がある PR で、2 回目のレビューが一覧を投稿せずに終了すると、`@pecotbot review` で実行する方法だけを PR にコメントする
      Given PR に、1 回目のレビューの指摘の一覧がある
      And 書き込みの権限を持つ人が、PR に `@pecotbot review` とコメントした
      When 2 回目の自動レビューが、指摘の一覧を投稿せずに終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了した」というコメントが、PR に投稿される
      And コメントに、`@pecotbot review` のコメントで、もう一度レビューできることが表示される
      But コメントに、commit の push でレビューできるという案内は表示されない

    @system-integration @github @scenario-review-finish-004
    Scenario: 1 つの実行が review-finish を 2 回起動しても、指摘の一覧が無いことを 1 件だけ PR にコメントする
      Given 開いている PR がある
      When 自動レビューが指摘の一覧を投稿せずに成功し、review-finish が 2 回実行される
      Then PR に、指摘の一覧が無いことを知らせる bot のコメントが 1 件だけ投稿される
