Feature: 情報セキュリティ

  @req-workflow-core-information-security-001
  Rule: GitHub の API の要求は、トークンを、GitHub の API のホストだけに送信する

    @component-integration
    Scenario: 応答がほかのホストへのリダイレクトだと、リダイレクト先に要求を送信しない
      Given GitHub の API が、状態コード 301 と、ほかのホストの URL の `Location` を返す
      When ツールが、GitHub の API に REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "demo", "branch": "main"}
        """
      Then 失敗の種別が `github-api` になる
      And ほかのホストは、要求を 1 件も受信しない

    @component-integration
    Scenario: 一覧の次のページの URL がほかのホストだと、要求を送信しない
      Given GitHub の API の一覧の応答の `Link` ヘッダーで、次のページの URL がほかのホストになっている
      When ツールが、一覧の次のページを読み取る
        """
        listOpenDependabotAlerts {"owner": "acme", "repository": "demo"}
        """
      Then 失敗の種別が `github-api` になる
      And ほかのホストは、要求を 1 件も受信しない

    @component
    Scenario: 環境変数 PECOT_GITHUB_API_URL にほかのホストを指定すると、要求を送信しない
      Given 環境変数 `PECOT_GITHUB_API_URL` が `https://example.com` になっている
      When ツールが、GitHub の API の接続先を決定する
        """
        resolveApiUrlOverride {}
        """
      Then 失敗の種別が `invalid-input` になる
      And エラーメッセージに、受け付ける URL の `http://127.0.0.1` と `http://localhost` が含まれる

  @req-workflow-core-information-security-002
  Rule: GitHub の API の要求は、リポジトリとブランチの名前で、要求の対象と異なる API のパスを指定できない

    @component-integration
    Scenario: リポジトリの名前が `..` だと、要求を送信せずに失敗する
      Given リポジトリの owner が `acme` で、名前が `..` になっている
      When ツールが、リポジトリの API に REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "..", "branch": "main"}
        """
      Then 失敗の種別が `github-api` になる
      And GitHub の API は、要求を 1 件も受信しない

    @component-integration
    Scenario: ブランチの名前の `?` と `#` は、パスの文字として送信する
      Given ブランチの名前が `feat/a?b#c` になっている
      When ツールが、ブランチの API に REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "demo", "branch": "feat/a?b#c"}
        """
      Then GitHub の API が受信する要求のパスの末尾が `feat/a%3Fb%23c` になる
      And 要求にクエリが付かない

  @req-workflow-core-information-security-003
  Rule: GitHub の API の失敗のエラーメッセージは、トークンの値を含まない

    @component-integration
    Scenario: 認証の失敗のエラーメッセージに、トークンの値が含まれない
      Given トークンの値が `ghp_secret_for_test` になっている
      And `gh auth token` がトークンを返さない
      And GitHub の API が 401 を返す
      When ツールが、GitHub の API に REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "demo", "branch": "main"}
        """
      Then エラーメッセージに `ghp_secret_for_test` が含まれない

    @component-integration
    Scenario: 接続の失敗のエラーメッセージに、トークンの値が含まれない
      Given トークンの値が `ghp_secret_for_test` になっている
      And GitHub の API の接続先が、接続を拒否する
      When ツールが、GitHub の API に REST の要求を送信する
        """
        getBranchSha {"owner": "acme", "repository": "demo", "branch": "main"}
        """
      Then エラーメッセージに `ghp_secret_for_test` が含まれない
