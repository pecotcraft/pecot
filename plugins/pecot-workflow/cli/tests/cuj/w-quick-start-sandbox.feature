Feature: w-quick

  Scenario: 小さな修正を頼むと、Issue を作り、feat で始まる Issue のブランチを 1 つ作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick pecotcraft/pecot-sandbox で {{prefix}} README に 1 行足す
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And 1 つ目の依頼の後に、検証用のリポで、題に接頭辞のある Issue が 1 件ある
    And スキルの観測で、子のセッションが作った Issue の番号で終わるブランチが検証用のリポに 1 つだけあり、名前が "feat/" で始まる
