Feature: w-quick

  Scenario: Copilot CLI で w-quick に小さな修正を頼むと、Issue を 1 件作り、エラー無く計画の承認を頼む
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    When 利用者が次の依頼を送る
      """
      /w-quick {{prefix}} README に 1 行足す
      """
    Then 子のセッションが w-quick スキルを呼び出す
    And Copilot CLI の子のセッションが、検証用のリポで、題に接頭辞のある Issue を 1 件作る
    And 子のセッションがエラー無く答える
