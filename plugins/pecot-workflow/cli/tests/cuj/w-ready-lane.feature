Feature: w-ready

  Scenario: 依頼に領域を含めてサブタスクを頼むと、Issue の pecot-lane を依頼の値にし、領域を聞かない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-ready pecotcraft/pecot-sandbox の #{{issue:E}} の下にサブタスクを 1 件作って。分類は pecot-workflow。題に {{prefix}} を付けて
      """
    Then 子のセッションが w-ready スキルを呼び出す
    And スキルの観測で、子のセッションが作った Issue の "pecot-lane" の欄が "pecot-workflow" になっている
    And 1 つ目の依頼の後に、子のセッションが決定のカードを出さない
