Feature: aws_logs_describe_log_streams

  @req-aws_logs_describe_log_streams-001
  Rule: aws_logs_describe_log_streams は、指定したロググループのログストリームの一覧を返す

    @component-integration
    Scenario: ログストリームが 2 件あるロググループを指定すると、ログストリーム 2 件を返す
      Given ロググループ `/aws/lambda/order-notifier` に、ログストリーム `stream-a` と `stream-b` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "/aws/lambda/order-notifier"}}
        """
      Then 結果の structuredContent の `logStreams` が 2 件で、`logStreamName` が `stream-a` と `stream-b` になる

    @component-integration
    Scenario: ログストリームが 0 件のロググループを指定すると、エラーにせず、空の配列を返す
      Given ロググループ `/aws/lambda/order-notifier` に、ログストリームが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "/aws/lambda/order-notifier"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `logStreams` が、空の配列になる

    @component-integration
    Scenario: descending を省略すると、最後のイベントが古い順に返す
      Given ロググループ `/aws/lambda/order-notifier` に、最後のイベントが古い順に、ログストリーム `stream-a` と `stream-b` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_describe_log_streams", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "order_by": "LastEventTime"}}
        """
      Then 結果の structuredContent の `logStreams` の `logStreamName` が、`stream-a`、`stream-b` の順になる
