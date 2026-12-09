Feature: w-active

  Scenario: Ready の Issue に着手すると、チェックを通して Issue のブランチを作り、カードを Active に移す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active pecotcraft/pecot-sandbox の #{{issue:A}}
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの branch_check のツールの結果の problems が空になる
    And スキルの観測で、子のセッションの board_check のツールの結果の problems が空になる
    And スキルの観測で、前提の Issue A の番号で終わるブランチが検証用のリポに 1 つだけある
    And スキルの観測で、前提の Issue A の "pecot-status" の欄が "Active" になっている
