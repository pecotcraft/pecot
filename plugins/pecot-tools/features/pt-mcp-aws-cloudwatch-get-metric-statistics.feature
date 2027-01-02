Feature: aws_cloudwatch_get_metric_statistics

  CloudWatch のメトリクスの統計を返すツールです。エージェントが、負荷やエラーの件数の推移を調べるときに使用します。

  @PT-MCP-AWS_CLOUDWATCH_GET_METRIC_STATISTICS-001
  Rule: aws_cloudwatch_get_metric_statistics は、指定したメトリクスの統計を返す

    @component-integration @PT-MCP-AWS_CLOUDWATCH_GET_METRIC_STATISTICS-001-001
    Scenario: キュー order-events の 2 時間の送信数を 1 時間ごとに取得すると、12 件と 30 件を返す
      Given CloudWatch に、キュー order-events の 2026 年 9 月 1 日 0 時からの送信数が、1 時間ごとに 12 件と 30 件ある
      When エージェントが、キュー order-events の 0 時から 2 時までの送信数の合計を、1 時間ごとに取得する
      Then メッセージの送信数の統計が返る
      Then 1 時間ごとの値が、2 つ返る
      Then 0 時からの 1 時間の送信数が、12 件になる
      Then 1 時からの 1 時間の送信数が、30 件になる
