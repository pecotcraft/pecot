Feature: aws_logs_describe_log_groups

  CloudWatch Logs のロググループを一覧にするツールです。エージェントが、読み取るロググループの名前を調べるときに使用します。

  @req-aws_logs_describe_log_groups-001
  Rule: aws_logs_describe_log_groups は、ロググループの一覧を返す

    @component-integration @scenario-aws_logs_describe_log_groups-001
    Scenario: 名前が /aws/lambda/ で始まるロググループを検索すると、名前が一致するロググループだけを返す
      Given CloudWatch Logs に、ロググループ /aws/lambda/order-notifier と /ecs/web がある
      When エージェントが、名前が /aws/lambda/ で始まるロググループを検索する
      Then ロググループ /aws/lambda/order-notifier だけが返る
