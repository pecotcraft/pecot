@e2e
Feature: pecot-workflow

  Scenario: ボードの状態を尋ねると、pecot-workflow のサーバがつながり、定義書のツールがすべて並ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      pecotcraft/pecot-sandbox の pecot のボードの状態を見せてください
      """
    Then system/init で pecot-workflow が connected になる
    And サーバの接続の確かめで、system/init に定義書の pecot-workflow のツールがすべて並ぶ
