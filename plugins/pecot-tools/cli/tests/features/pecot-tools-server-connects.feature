@system
Feature: pecot-tools

  Scenario: AWS の呼び出し元の確認を頼み、続けて依頼を送ると、pecot-tools のサーバがつながり、許可リストのツールが並ぶ
    Given 利用者がクラウドのスレッドで pecot-tools を読み込んでいる
    When 利用者が次の依頼を送る
      """
      AWS の呼び出し元を確かめて
      """
    And 利用者が同じスレッドで続けて次の依頼を送る
      """
      使える AWS のツールを一覧にして
      """
    Then 最後の system/init で pecot-tools が connected になる
    And 最後の system/init の tools に、pecot-tools の許可リストのツールがすべて並ぶ
