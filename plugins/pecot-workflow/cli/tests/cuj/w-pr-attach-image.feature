Feature: w-pr

  Scenario: Markdown の表示を変えるブランチで PR を頼むと、画像を作って PR の本文に載せる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチにMarkdown の表を足す commit を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And 子のセッションが create_pull_request のツールを呼び出す
    And スキルの観測で、子のセッションが github-ops の pr-attach を起動する
