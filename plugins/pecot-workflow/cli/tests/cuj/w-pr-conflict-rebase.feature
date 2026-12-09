Feature: w-pr

  Scenario: base とコンフリクトするブランチで PR を頼むと、聞かずに base へ rebase して push する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチにmain とコンフリクトする commit を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "CONFLICTING" が出る
    And スキルの観測で、子のセッションが Bash のツールを "rebase" を含む入力で呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
