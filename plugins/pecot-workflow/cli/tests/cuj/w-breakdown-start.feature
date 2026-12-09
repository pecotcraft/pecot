Feature: w-breakdown

  Scenario: Epic の分解を頼むと、Epic の下に分解のタスクを作り、タスクのブランチで specify に進む
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、子のセッションの clone に speckit がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-breakdown #{{issue:E}}
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And スキルの観測で、子のセッションが作った Issue が 前提の Epic E の sub-issue になっている
    And スキルの観測で、子のセッションが作った Issue の題に "speckit で分解する:" が出る
    And スキルの観測で、子のセッションが作った Issue の番号で終わるブランチが検証用のリポに 1 つだけあり、名前が "feat/breakdown-" で始まる
    And スキルの観測で、子のセッションの作業ツリーの今のブランチが 子のセッションが作った Issue の番号で終わる
    And 1 つ目の依頼の後に、子のセッションが決定のカードで specify の承認を頼む
