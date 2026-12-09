Feature: w-issueize

  Scenario: tasks.md の Issue 化に合意すると、フェーズごとの Issue を作り、後段の Issue を Blocked の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone に、前提の表のある tasks.md がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-issueize {{tasks}} #{{issue:E}}。Issue の題に {{prefix}} を付けてください
      ---
      示した範囲と前提で進めてください
      ---
      食い違いはありません。この内容で登録してください
      """
    Then 子のセッションが w-issueize スキルを呼び出す
    And 3 つ目の依頼の後に、検証用のリポで、題に接頭辞のある Issue が 2 件ある
    And スキルの観測で、子のセッションが作った Issue のうち、前提を持つものの "pecot-status" の欄が "Blocked" になっている
