Feature: w-pr

  Scenario: PR のマージを待つ間に PR がマージされると、手元を片付け、Issue が閉じる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージする
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-pr PR の題に {{prefix}} を付けてください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが作った PR がマージされている
    And 子のセッションが session_finish のツールを呼び出す
    And スキルの観測で、前提の Issue A が閉じている
    And スキルの観測で、子のセッションの作業ツリーに、前提の Issue A のブランチが無い
