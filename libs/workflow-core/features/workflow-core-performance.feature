Feature: 性能

  @req-workflow-core-performance-001
  Rule: remote と GitHub に接続する操作には制限時間があり、制限時間を超えると、応答を待たずに失敗を返す

    @system-integration
    Scenario: remote が応答しないと、ブランチの先頭の確認が 10 秒で終了する
      Given `origin` の URL が、接続を受け付けた後に応答しないサーバを指している
      When ツールが、`origin` の `lower` の先頭を確認する
        """
        remoteBranchHead {"cwd": "$DIRECTORY", "remote": "origin", "branch": "lower"}
        """
      Then 10 秒から 15 秒の間に、接続できないことを返す

    @component-integration
    Scenario: GitHub の API が応答しないと、制限時間で要求が失敗する
      Given GitHub の API が、接続を受け付けた後に応答しない
      When ツールが、制限時間を 2 秒にして REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "demo", "branch": "main", "timeoutMilliseconds": 2000}
        """
      Then 5 秒以内に接続の失敗を返し、エラーメッセージが `timed out` になる
