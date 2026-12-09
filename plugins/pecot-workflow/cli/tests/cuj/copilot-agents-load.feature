Feature: pecot-workflow

  Scenario: Copilot CLI に pecot-workflow と pecot-visual を読ませると、すべてのエージェントを警告無く読み込む
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 利用者が Copilot CLI で pecot-visual を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 子のセッションのモデルを手元の応答役にする
    When 利用者が次の依頼を送る
      """
      使えるエージェントを教えてください
      """
    Then Copilot CLI の出力に、読み込んだプラグインのエージェントがすべて並ぶ
    And Copilot CLI の出力に、警告とエラーの行が無い
