Feature: w-pr

  Scenario: github-ops の雛形が古いリポで画像の添付に進むと、workflow_install での置き直しを伝える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 本番の作業の前提として、pecotcraft/pecot の main の .github/workflows/pecot-github-ops.yml が古い雛形で、スレッドの作業ツリーが、pecotcraft/pecot のボードの Active の列の Issue のブランチにいて、そのブランチにMarkdown の表を足す commit を push してある
    When 利用者が本番の作業で次の発言を順に送った
      """
      /pecot-w:w-pr
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが github-ops の pr-attach を起動する
    And スキルの観測で、子のセッションの答えに "workflow_install" が出る
