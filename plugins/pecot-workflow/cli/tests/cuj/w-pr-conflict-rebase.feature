Feature: w-pr

  Scenario: base とコンフリクトするブランチで PR を頼むと、聞かずに base へ rebase して push する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "main とコンフリクトする" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージせずに閉じる
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-pr PR の題に {{prefix}} を付けてください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "CONFLICTING" が出る
    And スキルの観測で、子のセッションが Bash のツールを "rebase" を含む入力で呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
