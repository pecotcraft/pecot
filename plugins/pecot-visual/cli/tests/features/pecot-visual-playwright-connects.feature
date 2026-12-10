@system
Feature: pecot-visual

  Scenario: ページをブラウザで開くよう頼み、続けて依頼を送ると、pecot-visual-playwright のサーバがつながる
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    When 利用者が次の依頼を送る
      """
      example.com をブラウザで開いて題を教えて
      """
    And 利用者が同じスレッドで続けて次の依頼を送る
      """
      今の結果を 1 行でまとめてください
      """
    Then 最後の system/init で pecot-visual-playwright が connected になる
