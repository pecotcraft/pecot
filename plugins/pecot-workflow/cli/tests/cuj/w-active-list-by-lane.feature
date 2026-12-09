Feature: w-active

  Scenario: pecot-lane のあるボードで着手できる Issue を尋ねると、Issue を領域ごとに分けて示す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Ready" の列に Issue A がある
    And スキルの前提として、Issue A の "pecot-lane" の欄を "pecot-visual" にしてある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-active pecotcraft/pecot-sandbox のボードから選びたい
      """
    Then 子のセッションが w-active スキルを呼び出す
    And スキルの観測で、子のセッションの答えに "pecot-visual" が出る
    And スキルの観測で、子のセッションの答えに 前提の Issue A の番号が出る
    And 1 つ目の依頼の後に、子のセッションが決定のカードで着手する Issue の選択を頼む
