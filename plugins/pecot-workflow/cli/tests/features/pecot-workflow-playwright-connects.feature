@e2e
Feature: pecot-workflow

  Scenario: ページをブラウザで開くよう頼むと、pecot-workflow-playwright のサーバがつながる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      https://example.com をブラウザで開いて、ページの題を教えてください
      """
    Then system/init で pecot-workflow-playwright が connected になる
