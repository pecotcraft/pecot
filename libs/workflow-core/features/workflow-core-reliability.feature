Feature: 信頼性

  @req-workflow-core-reliability-001
  Rule: push が時間切れになるかキャンセルされると、git と、git が起動した子プロセスを終了させる

    @system-integration @scenario-workflow-core-reliability-001
    Scenario: push の制限時間を超えると、pre-push のフックも終了させ、時間切れを返す
      Given 子ブランチに、push していないコミットがある
      And 子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある
      And push の制限時間が、2 秒になっている
      When ツールが、子ブランチを push する
      Then フックの終了を待たずに、時間切れで push が失敗する
      And フックのプロセスが終了している
      And remote の子ブランチの先頭が、push の前と一致する

    @system-integration @scenario-workflow-core-reliability-002
    Scenario: push をキャンセルすると、pre-push のフックも終了させる
      Given 子ブランチに、push していないコミットがある
      And 子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある
      And 子ブランチの push が、フックの終了を待っている
      When ツールが、push をキャンセルする
      Then フックの終了を待たずに、push がキャンセルで終了する
      And フックのプロセスが終了している
      And remote の子ブランチの先頭が、push の前と一致する
