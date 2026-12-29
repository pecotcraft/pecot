Feature: aws_athena_get_query_execution

  Athena のクエリの実行の状態と統計を返すツールです。エージェントが、クエリの完了を確認するときに使用します。

  @req-aws_athena_get_query_execution-001
  Rule: aws_athena_get_query_execution は、指定した ID のクエリの実行情報を返す

    @component-integration
    Scenario: 完了したクエリの ID を指定すると、状態 SUCCEEDED と統計を返す
      Given Athena に、スキャンしたデータが 1048576 バイトで完了したクエリ `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_get_query_execution", "arguments": {"query_execution_id": "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e"}}
        """
      Then 結果の structuredContent の `QueryExecution.QueryExecutionId` が、指定した ID と一致する
      Then 結果の structuredContent の `QueryExecution.Status.State` が `SUCCEEDED` になる
      Then 結果の structuredContent の `QueryExecution.Statistics.DataScannedInBytes` が `1048576` になる
