Feature: 信頼性

  @req-workflow-core-reliability-001
  Rule: push が時間切れになるかキャンセルされると、git と、git が起動した子プロセスを終了させる

    @system-integration
    Scenario: push の制限時間を超えると、pre-push のフックも終了させ、時間切れを返す
      Given 子ブランチに、push していないコミットがある
      And 子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある
      When ツールが、制限時間を 2 秒にして子ブランチを push する
        """
        pushWithLease {"cwd": "$UPPER", "remote": "origin", "branch": "upper", "expectedSha": "$REMOTE_UPPER", "timeoutMilliseconds": 2000}
        """
      Then フックの終了を待たずに push が失敗し、理由が `timed-out` になる
      And フックのプロセスが終了している
      And `origin` の `upper` の先頭が、push の前と一致する

    @system-integration
    Scenario: push をキャンセルすると、pre-push のフックも終了させる
      Given 子ブランチに、push していないコミットがある
      And 子ブランチのリポジトリに、終了まで 30 秒かかる pre-push のフックがある
      And ツールが子ブランチの push を開始し、フックが実行されている
      When ツールが push をキャンセルする
        """
        abort {"reason": "stop"}
        """
      Then フックの終了を待たずに、キャンセルを示すエラーになる
      And フックのプロセスが終了している
      And `origin` の `upper` の先頭が、push の前と一致する
