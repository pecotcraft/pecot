Feature: aws_cloudwatch_get_metric_statistics

  CloudWatch のメトリクスの統計を返すツールです。エージェントが、負荷やエラーの件数の推移を調べるときに使用します。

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
