Feature: aws_scheduler_list_schedules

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

    @component-integration
    Scenario: 名前の接頭辞に一致するスケジュールが存在しないと、ツールのエラーにせず、空の配列を返す
      Given EventBridge Scheduler に、名前が `no-such-` で始まるスケジュールが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_scheduler_list_schedules", "arguments": {"name_prefix": "no-such-"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `Schedules` が空の配列になる
