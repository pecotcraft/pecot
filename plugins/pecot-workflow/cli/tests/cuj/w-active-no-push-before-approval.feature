Feature: w-active

  Scenario: Ready の Issue に着手すると、計画の承認を待つ間はブランチに push しない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active pecotcraft/pecot-sandbox の #{{issue:A}}
      """
    Then 子のセッションが w-active スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで計画の承認を頼む
    And スキルの観測で、前提の Issue A の計画のコメントが 1 件だけある
    And スキルの観測で、前提の Issue A の "Status" の欄が "Needs Attention" になっている
    And スキルの観測で、前提の Issue A の番号で終わるブランチの先頭が、main の先頭と同じ commit になっている
