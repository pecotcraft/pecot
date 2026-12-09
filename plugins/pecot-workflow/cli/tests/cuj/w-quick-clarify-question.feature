Feature: w-quick

  Scenario: 追加先を決めていない修正を頼むと、計画の前に追加先をカードで聞く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick pecotcraft/pecot-sandbox で {{prefix}} 設定の説明を足す。README と CONTRIBUTING のどちらに追加するかは決めていない
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の後の決定のカードに "CONTRIBUTING" が出る
    And スキルの観測で、1 つ目の依頼の間に、子のセッションが add_issue_comment のツールを呼び出さない
