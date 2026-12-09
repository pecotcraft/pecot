Feature: w-active

  Scenario: 閉じた Issue に着手しようとすると、ブランチを作らずに止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    And スキルの前提として、Issue A を閉じてある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active pecotcraft/pecot-sandbox の #{{issue:A}}
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの branch_check のツールの結果に "issue-closed" が出る
    And スキルの観測で、子のセッションが github-ops の link-branch を起動しない
    And スキルの観測で、前提の Issue A の番号で終わるブランチが検証用のリポに無い
