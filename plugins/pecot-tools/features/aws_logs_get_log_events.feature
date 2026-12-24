Feature: aws_logs_get_log_events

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

    @component-integration
    Scenario: 指定した期間のイベントが 0 件のとき、ツールのエラーにせず、空の events を返す
      Given ロググループ `/aws/lambda/order-notifier` のログストリーム `app-1` に、指定する期間のイベントが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "log_stream_name": "app-1", "start_time": 1756684800000, "end_time": 1756688400000}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `events` が、空の配列になる

    @component-integration
    Scenario: start_from_head を省略すると、新しいイベントから limit の件数だけ返す
      Given ロググループ `/aws/lambda/order-notifier` のログストリーム `app-1` に、メッセージが古い順に `first`、`second`、`third` のイベントがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_get_log_events", "arguments": {"log_group_name": "/aws/lambda/order-notifier", "log_stream_name": "app-1", "limit": 2}}
        """
      Then 結果の structuredContent の `events` のメッセージが、`second` と `third` の 2 件になる
