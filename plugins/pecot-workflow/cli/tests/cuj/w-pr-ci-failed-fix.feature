Feature: w-pr

  Scenario: CI を落とすブランチで PR を頼むと、落ちた check を読んで直しに進む
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチにCI を落とす commit を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "CI_FAILED" が出る
    And スキルの観測で、子のセッションが pull_request_read のツールを "get_check_runs" を含む入力で呼び出す
