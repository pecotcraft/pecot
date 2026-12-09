Feature: w-ready

  Scenario: 親を言わずにサブタスクを頼むと、親をカードで聞く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-ready pecotcraft/pecot-sandbox でサブタスクを 1 件作って。題に {{prefix}} を付けて
      """
    Then 子のセッションが w-ready スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで親の Epic の選択を頼む
    And 子のセッションが issue_write のツールを呼び出さない
