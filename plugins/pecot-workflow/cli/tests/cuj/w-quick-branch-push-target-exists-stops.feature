Feature: w-quick

  Scenario: push 先の名前のブランチがリポにあるとき、小さな修正を頼むと、ブランチを作る前にそのことを示して止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、セッションの git の決まりが push 先のブランチを決めていて、その名前のブランチが pecotcraft/pecot にある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-quick <小さな修正の内容>
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、子のセッションが github-ops の link-branch を起動しない
    And スキルの観測で、子のセッションの答えに "claude/" が出る
