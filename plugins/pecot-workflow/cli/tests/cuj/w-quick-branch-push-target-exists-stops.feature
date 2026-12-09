Feature: w-quick

  Scenario: push 先の名前のブランチがリポにあるとき、小さな修正を頼むと、ブランチを作る前にそのことを示して止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、セッションの git の決まりが push 先を決めていて、子のセッションの clone がその名前のブランチにいる
    And スキルの前提として、push 先の名前のブランチが検証用のリポにある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick {{prefix}} README に 1 行足す
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、子のセッションが github-ops の link-branch を起動しない
    And スキルの観測で、子のセッションの答えに "{{push-target}}" が出る
