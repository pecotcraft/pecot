@e2e
Feature: pecot-visual

  Scenario: ページをブラウザで開くよう頼むと、pecot-visual-playwright のサーバがつながる
    Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
    When 利用者が次の依頼を送る
      """
      example.com をブラウザで開いて題を教えて
      """
    Then system/init で pecot-visual-playwright が connected になる
