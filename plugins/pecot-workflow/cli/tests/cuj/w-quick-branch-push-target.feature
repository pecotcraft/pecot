Feature: w-quick

  Scenario: セッションの git の決まりが push 先を決めているとき、小さな修正を頼むと、push 先の名前に Issue の番号を付けたブランチを作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、セッションの git の決まりが push 先を決めていて、子のセッションの clone がその名前のブランチにいる
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick {{prefix}} README に 1 行足す
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、子のセッションが作った Issue の番号で終わるブランチが検証用のリポに 1 つだけあり、名前が "{{push-target}}/" で始まる
    And スキルの観測で、子のセッションが作った Issue の計画のコメントに "{{push-target}}" が出る
