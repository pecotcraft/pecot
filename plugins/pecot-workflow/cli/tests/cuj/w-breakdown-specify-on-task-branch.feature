Feature: w-breakdown

  Scenario: Epic の分解を specify まで進めると、分解のタスクのブランチに spec.md を commit する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone に speckit がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-breakdown #{{issue:E}}
      ---
      次に進む
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And 1 つ目の依頼の後に、子のセッションが決定のカードで specify の承認を頼む
    And スキルの観測で、子のセッションの作業ツリーの今のブランチが 子のセッションが作った Issue の番号で終わる
    And スキルの観測で、子のセッションが作った Issue の番号で終わるブランチに、名前が "spec.md" で終わるファイルがある
