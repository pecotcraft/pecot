Feature: w-pr

  Scenario: Markdown の表示を変えるブランチで PR を頼むと、画像を作って PR の本文に載せる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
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
    And スキルの観測で、子のセッションが作った PR の本文に画像がある
