Feature: 性能

  @req-workflow-core-performance-001
  Rule: remote と GitHub に接続する操作には制限時間があり、制限時間を超えると、応答を待たずに失敗を返す

    @system-integration @scenario-workflow-core-performance-001
    Scenario: remote が応答しないと、ブランチの先頭の確認が 10 秒で終了する
      Given remote が、接続を受け付けた後に応答しない
      When ツールが、remote のブランチの先頭を確認する
      Then 10 秒から 15 秒の間に、remote に接続できないことが返る

    @component-integration @scenario-workflow-core-performance-002
    Scenario: GitHub の API が応答しないと、制限時間で要求が失敗する
      Given GitHub が、接続を受け付けた後に応答しない
      And GitHub への要求の制限時間が、2 秒になっている
      When ツールが、GitHub からブランチを読み取る
      Then 5 秒以内に、時間切れで読み取りが失敗する
