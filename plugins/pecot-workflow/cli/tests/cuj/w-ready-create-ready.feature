Feature: w-ready

  Scenario: Epic の下にサブタスクを頼むと、Epic のサブタスクを Ready の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-ready pecotcraft/pecot-sandbox の #{{issue:E}} の下にサブタスクを 1 件作って。題に {{prefix}} を付けて
      """
    Then 子のセッションが w-ready スキルを呼び出す
    And 1 つ目の依頼の後に、検証用のリポで、題に接頭辞のある Issue が 1 件ある
    And スキルの観測で、子のセッションが作った Issue が 前提の Epic E の sub-issue になっている
    And スキルの観測で、子のセッションが作った Issue の "pecot-status" の欄が "Ready" になっている
