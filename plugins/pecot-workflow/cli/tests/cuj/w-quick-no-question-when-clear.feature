Feature: w-quick

  Scenario: 迷う点の無い修正を頼むと、質問のカードを出さずに計画の承認のカードまで進む
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-quick pecotcraft/pecot-sandbox で {{prefix}} README の誤字を直す
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And スキルの観測で、1 つ目の依頼の後に、決定のカードが 1 枚だけ出る
    And スキルの観測で、子のセッションが作った Issue の計画のコメントが 1 件だけある
