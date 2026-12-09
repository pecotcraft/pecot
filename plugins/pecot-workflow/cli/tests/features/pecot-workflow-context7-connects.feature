@e2e
Feature: pecot-workflow

  Scenario: ライブラリの文書を context7 で調べるよう頼むと、context7 のサーバがつながる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      vitest のドキュメントを context7 で調べてください
      """
    Then system/init で context7 が connected になる
