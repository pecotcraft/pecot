Feature: w-issueize

  Scenario: 前提の表の無い tasks.md の Issue 化を頼むと、文から読んだ前提を 4 列の表で示す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone に、前提の表の無い tasks.md がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-issueize {{tasks}} #{{issue:E}}
      """
    Then 子のセッションが w-issueize スキルを呼び出す
    And スキルの観測で、子のセッションの答えに、"Phase,前提,種類,理由" の列を持つ表が出る
    And スキルの観測で、子のセッションの答えに "スタック可" が出る
    And 子のセッションが issue_write のツールを呼び出さない
