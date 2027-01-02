Feature: aws_athena_get_query_execution

  Athena のクエリの実行の状態と統計を返すツールです。エージェントが、クエリの完了を確認するときに使用します。

  @PT-MCP-AWS_ATHENA_GET_QUERY_EXECUTION-001
  Rule: aws_athena_get_query_execution は、指定した ID のクエリの実行情報を返す

    @component-integration @PT-MCP-AWS_ATHENA_GET_QUERY_EXECUTION-001-001
    Scenario: データを 1,048,576 バイトスキャンしたクエリの状態を取得すると、完了の状態とスキャンした量を返す
      Given Athena に、データを 1,048,576 バイトスキャンして完了したクエリがある
      When エージェントが、完了したクエリの状態を取得する
      Then 完了したクエリの ID が返る
      Then クエリの状態が、完了になる
      Then スキャンしたデータが、1,048,576 バイトになる
