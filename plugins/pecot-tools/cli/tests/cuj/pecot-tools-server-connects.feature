Feature: pecot-tools

  Scenario: AWS の呼び出し元の確認を頼むと、pecot-tools のサーバがつながり、許可リストのツールが並ぶ
    Given 利用者がクラウドのスレッドで pecot-tools を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      AWS の呼び出し元を確かめて
      """
    Then system/init で pecot-tools が connected になる
    And system/init の tools に、pecot-tools の許可リストのツールがすべて並ぶ
