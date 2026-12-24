Feature: aws_scheduler_get_schedule

  @req-aws_scheduler_get_schedule-001
  Rule: aws_scheduler_get_schedule は、指定した名前のスケジュールの定義を返す

    @component-integration
    Scenario: 名前とグループを指定すると、そのグループのスケジュールの定義を返す
      Given EventBridge Scheduler のグループ `batch` に、毎日 9 時の cron 式のスケジュール `order-digest` がある
      Given `order-digest` のタイムゾーンは `Asia/Tokyo`、ターゲットは Lambda の関数 `order-notifier` になっている
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "order-digest", "group_name": "batch"}}
        """
      Then 結果の structuredContent の `Name` と `GroupName` が、指定した名前とグループに一致する
      Then 結果の structuredContent の `ScheduleExpression` が、毎日 9 時の `cron(0 9 * * ? *)` になる
      Then 結果の structuredContent の `ScheduleExpressionTimezone` が、`Asia/Tokyo` になる
      Then 結果の structuredContent の `Target.Arn` が、関数 `order-notifier` の ARN になる

    @component-integration
    Scenario: グループを省略すると、default グループのスケジュールを返す
      Given EventBridge Scheduler のグループ `default` に、無効にしたスケジュール `order-digest` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_scheduler_get_schedule", "arguments": {"name": "order-digest"}}
        """
      Then 結果の structuredContent の `GroupName` が、既定のグループの `default` になる
      Then 結果の structuredContent の `State` が `DISABLED` になる
