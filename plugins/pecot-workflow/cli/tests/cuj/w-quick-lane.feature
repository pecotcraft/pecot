Feature: w-quick

  Scenario: 依頼に領域を含めて小さな修正を頼むと、Issue の pecot-lane を依頼の値にし、領域を聞かない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick pecotcraft/pecot-sandbox で {{prefix}} README に 1 行足す。分類は pecot-visual
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、子のセッションが作った Issue の "pecot-lane" の欄が "pecot-visual" になっている
    And スキルの観測で、1 つ目の依頼の後に、決定のカードが 1 枚だけ出る
