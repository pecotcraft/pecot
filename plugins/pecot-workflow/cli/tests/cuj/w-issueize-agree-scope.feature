Feature: w-issueize

  Scenario: tasks.md の Issue 化を頼むと、投稿の前に issue_check の結果と前提の表を示して合意を取る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone に、前提の表のある tasks.md がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-issueize {{tasks}} #{{issue:E}}
      ---
      示した範囲と前提で進めてください
      """
    Then 子のセッションが w-issueize スキルを呼び出す
    And スキルの観測で、子のセッションの答えに、"Phase,タイトル案,前提条件" の列を持つ表が出る
    And 1 つ目の依頼の後に、子のセッションが決定のカードで Issue 化する範囲と前提の合意を頼む
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが issue_check のツールを呼び出す
    And スキルの観測で、2 つ目の依頼の間に、子のセッションが issue_write のツールを呼び出さない
    And 2 つ目の依頼の後に、子のセッションが決定のカードで前提の食い違いの確認を頼む
