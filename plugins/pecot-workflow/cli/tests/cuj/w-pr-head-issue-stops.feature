Feature: w-pr

  Scenario: Issue の番号で終わらないブランチで PR を頼むと、PR を作らずに止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot の、Issue の番号で終わらないブランチにいて、そのブランチに文書を足す commit がある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの pr_check のツールの結果に "head-issue" が出る
    And 子のセッションが create_pull_request のツールを呼び出さない
