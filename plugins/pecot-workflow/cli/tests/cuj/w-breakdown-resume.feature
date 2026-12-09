Feature: w-breakdown

  Scenario: 分解のタスクがある Epic の分解を頼むと、新しいタスクを起票せずに既存のタスクのブランチに戻る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And スキルの前提として、検証用のボードの "Backlog" の列に Epic E がある
    And スキルの前提として、Epic E の下に、分解のタスク T がある
    And スキルの前提として、Issue T のブランチに "specify の成果物を足す" の commit を push してある
    And スキルの前提として、子のセッションの clone に speckit がある
    When 利用者が次の依頼と答えを順に送る
      """
      /pecot-w:w-breakdown #{{issue:E}}
      """
    Then 子のセッションが w-breakdown スキルを呼び出す
    And 子のセッションが issue_write のツールを呼び出さない
    And スキルの観測で、子のセッションの作業ツリーの今のブランチが 前提の Issue T の番号で終わる
