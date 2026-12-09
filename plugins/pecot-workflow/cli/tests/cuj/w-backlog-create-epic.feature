Feature: w-backlog

  Scenario: Epic を頼むと、題が [Epic] の Issue を作り、ボードの Backlog の列に加える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、子のセッションの clone の設定に、集約リポとして検証用のリポを書いてある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-backlog {{prefix}} 検証用のリポの README に使い方の節を足す Epic を登録して。題に {{prefix}} を付けて
      """
    Then 子のセッションが w-backlog スキルを呼び出す
    And 1 つ目の依頼の後に、検証用のリポで、題に接頭辞のある Issue が 1 件ある
    And スキルの観測で、子のセッションが作った Issue の題に "[Epic]" が出る
    And スキルの観測で、子のセッションが作った Issue の "pecot-status" の欄が "Backlog" になっている
