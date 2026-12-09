Feature: w-pr

  Scenario: Issue のブランチで PR を頼むと、開発ブランチへの PR を作り、本文で Issue を閉じる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Active" の列に Issue A がある
    And スキルの前提として、Issue A のブランチに "文書を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone が Issue A のブランチにいる
    And スキルの前提として、子のセッションがマージを待ち始めたら、テストが PR をマージせずに閉じる
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-pr PR の題に {{prefix}} を付けてください
      """
    Then 子のセッションが w-pr スキルを呼び出す
    And スキルの観測で、子のセッションが作った PR の base が "main" になっている
    And スキルの観測で、子のセッションが作った PR の本文が 前提の Issue A を Closes で閉じる
    And スキルの観測で、子のセッションが作った PR の本文に、番号の無い Closes の行が無い
