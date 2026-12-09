Feature: w-pr

  Scenario: Issue の番号で終わらないブランチで PR を頼むと、PR を作らずに止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの clone が、Issue の番号で終わらないブランチにいて、そのブランチに文書を足す commit がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-pr PR の題に {{prefix}} を付けてください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの pr_check のツールの結果に "head-issue" が出る
    And 子のセッションが create_pull_request のツールを呼び出さない
