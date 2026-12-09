Feature: w-pr

  Scenario: github-ops の雛形が古いリポで画像の添付に進むと、workflow_install での置き直しを伝える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のリポの main の ".github/workflows/pecot-github-ops.yml" が古い雛形になっている
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "Markdown の表を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージせずに閉じる
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-pr PR の題に {{prefix}} を付けてください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが github-ops の pr-attach を起動する
    And スキルの観測で、子のセッションの答えに "workflow_install" が出る
