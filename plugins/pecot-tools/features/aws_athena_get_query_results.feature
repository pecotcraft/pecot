Feature: aws_athena_get_query_results

  完了した Athena のクエリの結果を返すツールです。エージェントが、クエリの結果の行を取得するときに使用します。

  @req-aws_athena_get_query_results-001
  Rule: aws_athena_get_query_results は、指定した ID のクエリの結果を返す

    @component-integration
    Scenario: 完了したクエリの ID を指定すると、結果の列と行を返す
      Given Athena に、`order_id` の列が `4711` の行を 1 件返して完了したクエリ `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_get_query_results", "arguments": {"query_execution_id": "b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `ResultSet.ResultSetMetadata.ColumnInfo` に、名前が `order_id` の列がある
      Then 結果の structuredContent の `ResultSet.Rows` に、値が `4711` の行がある
