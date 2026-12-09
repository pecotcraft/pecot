Feature: w-pr

  Scenario: PR がマージされずに閉じたブランチで PR を頼むと、閉じたことを伝えて止まり、ブランチを残す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、Issue A のブランチに、題に接頭辞のある PR がある
    And スキルの前提として、Issue A の PR をマージせずに閉じてある
    When 利用者が次の依頼と答えを順に送る
      """
      PR を作ってください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションの pr_check のツールの結果に "closed-unmerged" が出る
    And 子のセッションが create_pull_request のツールを呼び出さない
    And スキルの観測で、前提の Issue A の番号で終わるブランチが検証用のリポに 1 つだけある
