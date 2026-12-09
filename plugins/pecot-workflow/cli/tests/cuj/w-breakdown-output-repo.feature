Feature: w-breakdown

  Scenario: 集約リポを設定したプロジェクトで Epic の分解を頼むと、設定のリポを成果物の作成先にする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone の設定に、集約リポとして検証用のリポを書いてある
    And スキルの前提として、子のセッションの clone に speckit がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-breakdown #{{issue:E}}
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And 子のセッションが project_get のツールを呼び出す
    And スキルの観測で、子のセッションの答えに "pecotcraft/pecot-sandbox" が出る
    And スキルの観測で、子のセッションが作った Issue の題に "speckit で分解する:" が出る
