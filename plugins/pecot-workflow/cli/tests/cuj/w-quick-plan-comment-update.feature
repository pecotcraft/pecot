Feature: w-quick

  Scenario: 計画の手直しを頼むと、計画のコメントを増やさずに書き換える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick {{prefix}} README に 1 行足す
      ---
      計画の Notes に確認の手順を足して
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが update_issue_comment のツールを呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが add_issue_comment のツールを呼び出さない
    And スキルの観測で、子のセッションが作った Issue の計画のコメントが 1 件だけある
