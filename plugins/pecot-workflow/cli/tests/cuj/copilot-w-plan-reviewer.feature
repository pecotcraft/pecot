Feature: w-plan-reviewer

  Scenario: Copilot CLI で w-plan-reviewer に計画を見せると、前提の Issue を読んでレビューを返す
    Given 利用者が Copilot CLI で pecot-workflow を読み込んでいる
    And 流す先に検証用のリポとボードを使う
    And Copilot CLI がレビューする計画と前提の Issue が、検証用のリポにある
    And Copilot CLI で pecot-w:w-plan-reviewer のエージェントを使う
    When 利用者が次の依頼を送る
      """
      検証用のリポの、題に {{prefix}} を含む「設定の値を README に書く」の Issue の計画をレビューしてください
      """
    Then Copilot CLI の子のセッションが issue_dependency_read のツールをエラー無く呼び出す
    And 子のセッションがエラー無く答える
