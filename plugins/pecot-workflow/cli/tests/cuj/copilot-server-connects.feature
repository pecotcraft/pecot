Feature: pecot-workflow

  Scenario: Copilot CLI でボードの状態を尋ねると、pecot-workflow のサーバが、定義書のツールをすべて読み込む
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      pecot のボードの状態を見せてください
      """
    Then Copilot CLI の出力で、pecot-workflow のサーバがプラグインから登録され、ツールを読み込む
    And Copilot CLI の出力で、pecot-workflow のサーバが、定義書のツールと同じ数のツールを読み込む
