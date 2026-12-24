Feature: aws_logs_filter_log_events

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

    @component-integration
    Scenario: 期間とログストリームの名前の接頭辞を指定すると、その範囲のログイベントを返す
      Given ロググループ `/aws/lambda/order-api` に、名前が `2026/09` で始まるログストリームがある
      Given そのログストリームに、時刻が 1756684801000 のログイベント `ERROR order 4711 failed` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-api", "log_stream_name_prefix": "2026/09", "start_time": 1756684800000, "end_time": 1756688400000}}
        """
      Then 結果の structuredContent の `events` が、メッセージが `ERROR order 4711 failed` のログイベント 1 件になる

    @component-integration
    Scenario: フィルタパターンに合うログイベントが 0 件のときは、ツールのエラーにせず、空の events を返す
      Given ロググループ `/aws/lambda/order-api` に、フィルタパターン `FATAL` に合うログイベントが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-api", "filter_pattern": "FATAL"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `events` が、空の配列になる

  @req-aws_logs_filter_log_events-002
  Rule: aws_logs_filter_log_events は、log_stream_names と log_stream_name_prefix の同時の指定を拒否する

    @component-integration
    Scenario: log_stream_names と log_stream_name_prefix を同時に指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_logs_filter_log_events", "arguments": {"log_group_name": "/aws/lambda/order-api", "log_stream_names": ["a"], "log_stream_name_prefix": "2026/09"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が、`log_stream_names` と `log_stream_name_prefix` の両方の名前を含む
      Then awscli は起動されない
