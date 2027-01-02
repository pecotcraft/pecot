Feature: aws_logs_filter_log_events

  CloudWatch Logs のロググループから、条件に合うログを検索するツールです。エージェントが、エラーなどのログを検索するときに使用します。

  @PT-MCP-AWS_LOGS_FILTER_LOG_EVENTS-001
  Rule: aws_logs_filter_log_events は、条件に合うログイベントを返す

    @component-integration @PT-MCP-AWS_LOGS_FILTER_LOG_EVENTS-001-001
    Scenario: ERROR を含むログを検索すると、一致する「ERROR order 4711 failed」のログを返す
      Given ロググループ /aws/lambda/order-api に、「ERROR order 4711 failed」のログがある
      When エージェントが、ロググループ /aws/lambda/order-api の ERROR を含むログを検索する
      Then 「ERROR order 4711 failed」のログが 1 件返る
