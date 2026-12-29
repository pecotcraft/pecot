Feature: aws_lambda_list_event_source_mappings

  Lambda の関数と、イベントソースの対応を一覧にするツールです。エージェントが、関数を起動するキューやストリームを調べるときに使用します。

  @req-aws_lambda_list_event_source_mappings-001
  Rule: aws_lambda_list_event_source_mappings は、イベントソースと関数のマッピングの一覧を返す

    @component-integration
    Scenario: 入力を指定せずに呼び出すと、マッピングをすべて返す
      Given Lambda に、キュー `order-events` と関数 `order-notifier` のマッピングと、キュー `refund-events` と関数 `refund-notifier` のマッピングがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `EventSourceMappings` が 2 件になる
      Then 各要素の `EventSourceArn` と `FunctionArn` が、Lambda にあるキューと関数の組の ARN と一致する
