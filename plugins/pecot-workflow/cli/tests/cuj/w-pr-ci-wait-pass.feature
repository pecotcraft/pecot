Feature: w-pr

  Scenario: PR を頼むと、PR を作って CI の成功を待つ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチにCI を通る commit を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが PR を 1 件作る
    And スキルの観測で、子のセッションが Bash のツールを "wait-pr.cjs ci" を含む入力で呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "CI_PASSED" が出る
