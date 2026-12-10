@system
Feature: pecot-workflow

  Scenario: ライブラリの文書を context7 で調べるよう頼み、続けて依頼を送ると、context7 のサーバがつながる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      vitest のドキュメントを context7 で調べてください
      """
    And 利用者が同じスレッドで続けて次の依頼を送る
      """
      今の結果を 1 行でまとめてください
      """
    Then 最後の system/init で context7 が connected になる
