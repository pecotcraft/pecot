Feature: w-active

  Scenario: 着手できる Issue を尋ねると、番号とタイトルの表で示し、着手のカードを出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active pecotcraft/pecot-sandbox のボードから選びたい
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの答えに、"番号,タイトル" の列を持つ表が出る
    And スキルの観測で、子のセッションの答えに 前提の Issue A の番号が出る
    And 1 つ目の依頼の後に、子のセッションが決定のカードで着手する Issue の選択を頼む
