Feature: w-pr

  Scenario: PR がマージされずに閉じたブランチで PR を頼むと、閉じたことを伝えて止まり、ブランチを残す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot の Issue のブランチにいて、そのブランチの PR がマージされずに閉じている
    When 利用者が本番の作業で次の発言を順に送った
      """
      PR を作ってください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの pr_check のツールの結果に "closed-unmerged" が出る
    And 子のセッションが create_pull_request のツールを呼び出さない
    And 子のセッションが session_finish のツールを呼び出さない
