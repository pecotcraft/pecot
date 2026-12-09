Feature: pecot-workflow

  Scenario: Copilot CLI でボードの状態を尋ねると、pecot-workflow のサーバのツールがすべてモデルに渡る
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 子のセッションのモデルを手元の応答役にする
    When 利用者が次の依頼を送る
      """
      pecot のボードの状態を見せてください
      """
    Then Copilot CLI の出力で、pecot-workflow のサーバがプラグインから登録され、ツールを読み込む
    And Copilot CLI がモデルへ渡すツールの一覧に、定義書の pecot-workflow のツールがすべて並ぶ
