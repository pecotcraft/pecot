Feature: w-help

  Scenario: Copilot CLI でサブエージェントのモデルの選び方を尋ねると、w-help が agent-models.md を読んで答える
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      pecot のサブエージェントのモデルの選び方を教えてください
      """
    Then 子のセッションが w-help スキルを呼び出す
    And Copilot CLI の子のセッションが agent-models.md のファイルを読む
    And 子のセッションがエラー無く答える
