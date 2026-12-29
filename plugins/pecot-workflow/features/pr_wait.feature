Feature: pr_wait

  PR の CI の完了か、PR のマージを待つツールです。w-pr が、PR を作成・更新した後に使用します。

  @req-pr_wait-001
  Rule: pr_wait は、GitHub の REST API で PR を読み、CI の完了か PR の状態の変化を待って、結果を返す

    @component-integration
    Scenario: CI の結果が成功の PR を ci で待つと、CI_PASSED を返す
      Given PR `acme/app#7` の head の commit のチェックが、すべて成功している
      And 環境変数に GitHub のトークンがあり、gh が導入されていない
      When エージェントが `pr_wait` を次の入力で呼び出す
        """
        {"mode": "ci", "pr_ref": "https://github.com/acme/app/pull/7"}
        """
      Then 結果の `outcome` が `CI_PASSED` になる

  @req-pr_wait-002
  Rule: pr_wait は、MCP の tasks に対応するクライアントには task を返し、待ちが完了すると task の結果を返す

    @component-integration
    Scenario: tasks に対応するクライアントが呼び出すと、チェックの完了を待たずに task が返る
      Given クライアントが MCP の tasks への対応を宣言している
      And PR `acme/app#7` の head の commit のチェックが、実行中になっている
      When エージェントが `pr_wait` を次の入力で呼び出す
        """
        {"mode": "ci", "pr_ref": "https://github.com/acme/app/pull/7", "interval_seconds": 0.2}
        """
      Then 呼び出しの結果として、task が返る
      And チェックがすべて成功すると、task の結果の `outcome` が `CI_PASSED` になる
