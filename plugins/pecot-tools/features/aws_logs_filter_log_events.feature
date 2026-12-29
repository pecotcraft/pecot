Feature: aws_logs_filter_log_events

  CloudWatch Logs のロググループから、条件に合うログを検索するツールです。エージェントが、エラーなどのログを検索するときに使用します。

  @req-aws_logs_filter_log_events-001
  Rule: aws_logs_filter_log_events は、条件に合うログイベントを返す

    @component-integration
    Scenario: フィルタパターンを指定すると、そのパターンに合うログイベントを返す
      Given ロググループ `/aws/lambda/order-api` に、フィルタパターン `ERROR` に合うログイベント `ERROR order 4711 failed` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-api", "filter_pattern": "ERROR"}}
        """
      Then 結果の structuredContent の `events` が、メッセージが `ERROR order 4711 failed` のログイベント 1 件になる
