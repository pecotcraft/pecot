Feature: aws_logs_describe_log_groups

  CloudWatch Logs のロググループを一覧にするツールです。エージェントが、読み取るロググループの名前を調べるときに使用します。

  @PT-MCP-AWS_LOGS_DESCRIBE_LOG_GROUPS-001
  Rule: aws_logs_describe_log_groups は、ロググループの一覧を返す

    @component-integration @PT-MCP-AWS_LOGS_DESCRIBE_LOG_GROUPS-001-001
    Scenario: 名前が /aws/lambda/ で始まるロググループを検索すると、名前が一致するロググループだけを返す
      Given CloudWatch Logs に、ロググループ /aws/lambda/order-notifier と /ecs/web がある
      When エージェントが、名前が /aws/lambda/ で始まるロググループを検索する
      Then ロググループ /aws/lambda/order-notifier だけが返る
