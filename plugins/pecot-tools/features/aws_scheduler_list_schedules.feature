Feature: aws_scheduler_list_schedules

  EventBridge Scheduler のスケジュールを一覧にするツールです。エージェントが、スケジュールの名前や状態を調べるときに使用します。

  @req-aws_scheduler_list_schedules-001
  Rule: aws_scheduler_list_schedules は、EventBridge Scheduler のスケジュールの一覧を返す

    @component-integration
    Scenario: 引数を指定しないと、すべてのグループのスケジュールを返す
      Given EventBridge Scheduler のグループ `default` に、スケジュール `order-digest` がある
      Given EventBridge Scheduler のグループ `batch` に、スケジュール `nightly-report` がある
      Given EventBridge Scheduler に、ほかのスケジュールは無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_scheduler_list_schedules", "arguments": {}}
        """
      Then 結果の structuredContent の `Schedules` に、`order-digest` と `nightly-report` の 2 件だけがある
