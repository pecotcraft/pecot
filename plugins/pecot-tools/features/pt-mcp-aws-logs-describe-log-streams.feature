Feature: aws_logs_describe_log_streams

  CloudWatch Logs のログストリームを一覧にするツールです。エージェントが、最新のログストリームの名前を調べるときに使用します。

  @PT-MCP-AWS_LOGS_DESCRIBE_LOG_STREAMS-001
  Rule: aws_logs_describe_log_streams は、指定したロググループのログストリームの一覧を返す

    @component-integration @PT-MCP-AWS_LOGS_DESCRIBE_LOG_STREAMS-001-001
    Scenario: ロググループ /aws/lambda/order-notifier のログストリームの一覧を取得すると、2 件を返す
      Given ロググループ /aws/lambda/order-notifier に、ログストリーム stream-a と stream-b がある
      When エージェントが、ロググループ /aws/lambda/order-notifier のログストリームの一覧を取得する
      Then ログストリーム stream-a と stream-b の 2 件が返る
