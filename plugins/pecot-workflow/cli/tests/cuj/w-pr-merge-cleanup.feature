Feature: w-pr

  Scenario: PR のマージを待つ間に PR がマージされると、マージを見て手元を片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチに文書を足す commit を push してあり、利用者が PR をマージする
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの Bash のツールの結果に "MERGED" が出る
    And 子のセッションが session_finish のツールを呼び出す
    And スキルの観測で、子のセッションの session_finish のツールがエラーでない結果を返す
