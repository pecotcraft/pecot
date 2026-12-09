Feature: w-help

  Scenario: 前提を付けてから外すように頼むと、付けた前提を外し、Issue を Ready に戻す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    And スキルの前提として、検証用のボードの "Ready" の列に Issue B がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-help #{{issue:B}} に #{{issue:A}} のマージ待ちの前提を付けて
      ---
      その前提を外して
      """
    Then 子のセッションが w-help スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の間に、子のセッションが issue_dependency_write のツールを "add" を含む入力で呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが issue_dependency_write のツールを "remove" を含む入力で呼び出す
    And スキルの観測で、前提の Issue B に前提が無い
    And スキルの観測で、前提の Issue B の "pecot-status" の欄が "Ready" になっている
