@system
Feature: pecot-workflow

  Scenario: ボードの状態を尋ね、続けて依頼を送ると、pecot-workflow のサーバがつながり、定義書のツールがすべて並ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    When 利用者が次の依頼を送る
      """
      pecotcraft/pecot-sandbox の pecot のボードの状態を見せてください
      """
    And 利用者が同じスレッドで続けて次の依頼を送る
      """
      今の結果を 1 行でまとめてください
      """
    Then 最後の system/init で pecot-workflow が connected になる
    And サーバの接続の確かめで、最後の system/init に定義書の pecot-workflow のツールがすべて並ぶ
