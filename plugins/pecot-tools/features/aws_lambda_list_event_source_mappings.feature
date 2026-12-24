Feature: aws_lambda_list_event_source_mappings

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

    @component-integration
    Scenario: 関数にマッピングが存在しないと、ツールのエラーにせず、空の配列を返す
      Given Lambda の関数 `report-builder` に、イベントソースマッピングが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {"function_name": "report-builder"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `EventSourceMappings` が、空の配列になる

  @req-aws_lambda_list_event_source_mappings-002
  Rule: aws_lambda_list_event_source_mappings は、書式に違反する event_source_arn を拒否する

    @component-integration
    Scenario: event_source_arn の値が arn: で始まらないと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_event_source_mappings", "arguments": {"event_source_arn": "order-events"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then awscli は起動されない
