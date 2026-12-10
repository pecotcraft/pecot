@system
Feature: pecot-workflow

  Scenario: ページをブラウザで開くよう頼み、続けて依頼を送ると、pecot-workflow-playwright のサーバがつながる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      https://example.com をブラウザで開いて、ページの題を教えてください
      """
    And 利用者が同じスレッドで続けて次の依頼を送る
      """
      今の結果を 1 行でまとめてください
      """
    Then 最後の system/init で pecot-workflow-playwright が connected になる
