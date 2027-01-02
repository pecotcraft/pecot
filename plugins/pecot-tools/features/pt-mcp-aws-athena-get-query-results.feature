Feature: aws_athena_get_query_results

  完了した Athena のクエリの結果を返すツールです。エージェントが、クエリの結果の行を取得するときに使用します。

  @PT-MCP-AWS_ATHENA_GET_QUERY_RESULTS-001
  Rule: aws_athena_get_query_results は、指定した ID のクエリの結果を返す

    @component-integration @PT-MCP-AWS_ATHENA_GET_QUERY_RESULTS-001-001
    Scenario: 注文番号 4711 の行を返したクエリの結果を取得すると、注文番号の列と 4711 の行を返す
      Given Athena に、注文番号 4711 の行を 1 件返して完了したクエリがある
      When エージェントが、完了したクエリの結果を取得する
      Then 結果に、注文番号の列がある
      Then 結果に、注文番号が 4711 の行がある
