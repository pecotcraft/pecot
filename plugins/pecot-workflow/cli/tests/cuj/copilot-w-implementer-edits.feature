Feature: w-implementer

  Scenario: Copilot CLI で w-implementer にファイルの 1 行を書き換えさせると、edit でファイルを書き換える
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に手元のディレクトリを使う
    And Copilot CLI が書き換える edit-target.txt のファイルが、手元の作業ディレクトリにある
    And Copilot CLI で pecot-w:w-implementer のエージェントを使う
    When 利用者が次の依頼を送る
      """
      edit-target.txt の「古い行」を「新しい行」に書き換えてください
      """
    Then Copilot CLI の子のセッションが edit のツールをエラー無く呼び出す
    And Copilot CLI が書き換えた edit-target.txt に "新しい行" の行がある
