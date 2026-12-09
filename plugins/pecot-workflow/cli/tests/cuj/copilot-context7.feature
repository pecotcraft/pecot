Feature: pecot-workflow

  Scenario: Copilot CLI で文書を調べるよう頼むと、context7 のサーバがプラグインから起動し、ツールを読み込む
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    When 利用者が次の依頼を送る
      """
      vitest のドキュメントを context7 で調べてください
      """
    Then Copilot CLI の出力で、context7 のサーバがプラグインから登録され、ツールを読み込む
