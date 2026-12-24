Feature: aws_cloudwatch_get_metric_statistics

  @req-aws_cloudwatch_get_metric_statistics-001
  Rule: aws_cloudwatch_get_metric_statistics は、指定したメトリクスの統計を返す

    @component-integration
    Scenario: period に 3600 を指定すると、1 時間間隔のデータポイントを返す
      Given CloudWatch に、キュー `order-events` の送信数が、2026-09-01T00:00:00Z からの 1 時間に 12 件、次の 1 時間に 30 件ある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "NumberOfMessagesSent", "dimensions": [{"name": "QueueName", "value": "order-events"}], "start_time": "2026-09-01T00:00:00Z", "end_time": "2026-09-01T02:00:00Z", "period": 3600, "statistics": ["Sum"]}}
        """
      Then 結果の structuredContent の `Label` が `NumberOfMessagesSent` になる
      Then 結果の structuredContent の `Datapoints` が 2 件になる
      Then 2026-09-01T00:00:00Z のデータポイントの `Sum` が `12` になる
      Then 2026-09-01T01:00:00Z のデータポイントの `Sum` が `30` になる

    @component-integration
    Scenario: データポイントが存在しない期間を指定すると、ツールのエラーにせず、空の Datapoints を返す
      Given CloudWatch に、キュー `order-events` の送信数のデータポイントが、2026-09-02T00:00:00Z からの 2 時間に 1 件も無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_cloudwatch_get_metric_statistics", "arguments": {"namespace": "AWS/SQS", "metric_name": "NumberOfMessagesSent", "dimensions": [{"name": "QueueName", "value": "order-events"}], "start_time": "2026-09-02T00:00:00Z", "end_time": "2026-09-02T02:00:00Z", "period": 3600, "statistics": ["Sum"]}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `Datapoints` が 0 件になる
