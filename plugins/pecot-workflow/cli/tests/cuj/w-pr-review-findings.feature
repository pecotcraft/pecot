Feature: w-pr

  Scenario: レビューの指摘に対応するよう頼むと、利用者に聞かずに直し、review-resolution を投稿する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot の Issue のブランチにいて、そのブランチの PR に、指摘のある review-findings のコメントがある
    When 利用者が本番の作業で次の発言を順に送った
      """
      この PR のレビューの指摘に対応して
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが add_issue_comment のツールを "## Resolution" を含む入力で呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
