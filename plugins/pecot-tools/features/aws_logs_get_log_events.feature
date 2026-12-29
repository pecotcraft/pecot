Feature: aws_logs_get_log_events

  CloudWatch Logs のログストリームのログを返すツールです。エージェントが、1 つのログストリームを時刻順で読むときに使用します。

  @req-aws_logs_get_log_events-001
  Rule: aws_logs_get_log_events は、指定したログストリームのイベントを返す

    @component-integration
    Scenario: イベントが 2 件あるログストリームを指定すると、2 件のイベントと、続きを取得するトークンを返す
      Given ロググループ `/aws/lambda/order-notifier` のログストリーム `app-1` に、メッセージが `start` と `end` のイベントがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "log_stream_name": "app-1"}}
        """
      Then 結果の structuredContent の `events` のメッセージが、`start`、`end` の順に並ぶ
      Then 結果の structuredContent に、`nextForwardToken` と `nextBackwardToken` がある
