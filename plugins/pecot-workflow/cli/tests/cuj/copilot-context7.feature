Feature: pecot-workflow

  Scenario: Copilot CLI で文書を調べるよう頼むと、context7 のサーバがプラグインから起動し、ツールがモデルに渡る
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And 子のセッションのモデルを手元の応答役にする
    When 利用者が次の依頼を送る
      """
      vitest のドキュメントを context7 で調べてください
      """
    Then Copilot CLI の出力で、context7 のサーバがプラグインから登録され、ツールを読み込む
    And Copilot CLI がモデルへ渡すツールの一覧に、context7 のサーバのツールが並ぶ
