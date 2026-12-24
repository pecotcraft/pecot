Feature: aws_logs_describe_log_groups

  @req-aws_logs_describe_log_groups-001
  Rule: aws_logs_describe_log_groups は、ロググループの一覧を返す

    @component-integration
    Scenario: 引数を指定せずに呼び出すと、すべてのロググループを返す
      Given CloudWatch Logs に、ロググループ `/aws/lambda/order-notifier` と `/ecs/web` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_describe_log_groups", "arguments": {}}
        """
      Then 結果の structuredContent の `logGroups` の `logGroupName` が、`/aws/lambda/order-notifier` と `/ecs/web` の 2 件になる

    @component-integration
    Scenario: 名前の接頭辞を指定すると、接頭辞に一致するロググループだけを返す
      Given CloudWatch Logs に、`/aws/lambda/` で始まるロググループ `/aws/lambda/order-notifier` と、ほかのロググループ `/ecs/web` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_describe_log_groups", "arguments": {"log_group_name_prefix": "/aws/lambda/"}}
        """
      Then 結果の structuredContent の `logGroups` の `logGroupName` が、`/aws/lambda/order-notifier` だけになる
