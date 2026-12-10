@system
Feature: pecot-workflow

  Scenario: クラウドのスレッドでスキルを使うと、SessionStart のフックが成功で終わる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-help pecot の使い方を教えて
      """
    Then セッションの記録で、SessionStart のフックが 1 つ以上あり、どれも success で終わる
