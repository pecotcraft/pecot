Feature: w-quick

  Scenario: セッションの git の決まりが push 先を決めているとき、小さな修正を頼むと、push 先の名前に Issue の番号を付けたブランチを作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、セッションの git の決まりが push 先のブランチを決めていて、その名前のブランチが pecotcraft/pecot に無い
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-quick <小さな修正の内容>
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、github-ops の link-branch で作るブランチが、子のセッションが作った Issue の番号で終わり、名前が "claude/" で始まる
    And スキルの観測で、子のセッションが作った Issue に書く計画のコメントに "claude/" が出る
