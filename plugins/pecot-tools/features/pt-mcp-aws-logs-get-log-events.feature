Feature: aws_logs_get_log_events

  CloudWatch Logs のログストリームのログを返すツールです。エージェントが、1 つのログストリームを時刻順で読むときに使用します。

  @PT-MCP-AWS_LOGS_GET_LOG_EVENTS-001
  Rule: aws_logs_get_log_events は、指定したログストリームのイベントを返す

    @component-integration @PT-MCP-AWS_LOGS_GET_LOG_EVENTS-001-001
    Scenario: ログが 2 件あるログストリーム app-1 を取得すると、2 件のログと、続きのトークンを返す
      Given ロググループ /aws/lambda/order-notifier のログストリーム app-1 に、「start」と「end」のログがある
      When エージェントが、ロググループ /aws/lambda/order-notifier のログストリーム app-1 のログを取得する
      Then 「start」と「end」のログが、この順に返る
      Then 後のログと前のログの、それぞれの続きのトークンが返る
