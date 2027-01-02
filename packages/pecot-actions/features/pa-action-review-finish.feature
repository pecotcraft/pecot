Feature: review finish

  PR のレビューが停止するか、指摘の一覧を投稿せずに終了すると、PR にコメントする action です。pecot-review.yml が、レビューの後に使用します。

  @PA-ACTION-REVIEW_FINISH-001
  Rule: `review-finish` は、もし自動レビューが指摘の一覧を投稿せずに成功で終了したなら、指摘の一覧が無いことを PR にコメントする

    @system @PA-ACTION-REVIEW_FINISH-001-001
    Scenario: 自動レビューが「どちらで進めますか」と質問して終了すると、「自動レビューが指摘の一覧を投稿せずに終了しました」と PR にコメントする
      Given レビューの結果の無い PR がある
      When 自動レビューが、指摘を投稿せずに「どちらで進めますか」と質問して終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了しました」というコメントが、PR に投稿される
      And コメントに、commit の push か `@pecotbot review` のコメントで、もう一度レビューできることが表示される

    @system @PA-ACTION-REVIEW_FINISH-001-002
    Scenario: 自動レビューが 1 件の指摘を行へのコメントだけで投稿して終了すると、指摘が行へのコメントだけにあることを PR にコメントする
      Given 自動レビューが、PR の行に 1 件の指摘をコメントした
      When 自動レビューが、指摘の一覧を投稿せずに終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了しました」というコメントが、PR に投稿される
      And コメントに、指摘が行へのコメントだけに投稿されていることが表示される

    @system @PA-ACTION-REVIEW_FINISH-001-003
    Scenario: 1 回目の指摘の一覧がある PR で、2 回目のレビューが一覧を投稿せずに終了すると、`@pecotbot review` で実行する方法だけを PR にコメントする
      Given PR に、1 回目のレビューの指摘の一覧がある
      And 書き込みの権限を持つ人が、PR に `@pecotbot review` とコメントした
      When 2 回目の自動レビューが、指摘の一覧を投稿せずに終了する
      Then 「自動レビューが指摘の一覧を投稿せずに終了しました」というコメントが、PR に投稿される
      And コメントに、`@pecotbot review` のコメントで、もう一度レビューできることが表示される
      But コメントに、commit の push でレビューできるという案内は表示されない

    @system-integration @github @PA-ACTION-REVIEW_FINISH-001-004
    Scenario: 1 つの実行が review-finish を 2 回起動しても、指摘の一覧が無いことを 1 件だけ PR にコメントする
      Given 開いている PR がある
      When 自動レビューが指摘の一覧を投稿せずに成功し、review-finish が 2 回実行される
      Then PR に、指摘の一覧が無いことを知らせる bot のコメントが 1 件だけ投稿される

  @PA-ACTION-REVIEW_FINISH-002
  Rule: `review-finish` は、もし自動レビューがターンの上限を超えて終了したなら、上限で停止したことと、上限を変更する方法を PR にコメントする

    @system @PA-ACTION-REVIEW_FINISH-002-001
    Scenario: 上限が 60 ターンの自動レビューが 69 ターンで終了すると、「原因」に「ターン数または実行時間の上限に達しました」と記載したコメントを PR に投稿する
      Given 自動レビューのターンの上限が、60 に設定されている
      When 自動レビューが、69 ターンで終了する
      Then 「原因」に「ターン数または実行時間の上限に達しました」と記載したコメントが、PR に投稿される
      And コメントに、変数 `PECOT_REVIEW_MAX_TURNS` でターンの上限を上げる方法が表示される

  @PA-ACTION-REVIEW_FINISH-003
  Rule: `review-finish` は、もし自動レビューが指摘の一覧を投稿した後に停止したなら、一覧を投稿した後に停止したことを PR にコメントする

    @system @PA-ACTION-REVIEW_FINISH-003-001
    Scenario: 指摘の一覧を投稿した自動レビューが、上限の 60 ターンを超えて 69 ターンで終了すると、「指摘の一覧」に「投稿済み」と記載したコメントを PR に投稿する
      Given 自動レビューのターンの上限が、60 に設定されている
      And 自動レビューが、PR に指摘の一覧を投稿した
      When 自動レビューが、69 ターンで終了する
      Then 「指摘の一覧」に「投稿済み」と記載したコメントが、PR に投稿される

    @system @PA-ACTION-REVIEW_FINISH-003-002
    Scenario: 指摘の一覧を投稿した自動レビューが 30 分の上限で停止すると、「指摘の一覧」に「投稿済み」と記載したコメントを PR に投稿する
      Given 自動レビューの時間の上限が、30 分に設定されている
      And 自動レビューが、PR に指摘の一覧を投稿した
      When 自動レビューが、開始から 30 分で停止する
      Then 「指摘の一覧」に「投稿済み」と記載したコメントが、PR に投稿される
