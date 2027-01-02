Feature: aws_scheduler_list_schedules

  EventBridge Scheduler のスケジュールを一覧にするツールです。エージェントが、スケジュールの名前や状態を調べるときに使用します。

  @PT-MCP-AWS_SCHEDULER_LIST_SCHEDULES-001
  Rule: aws_scheduler_list_schedules は、EventBridge Scheduler のスケジュールの一覧を返す

    @component-integration @PT-MCP-AWS_SCHEDULER_LIST_SCHEDULES-001-001
    Scenario: グループを指定せずにスケジュールの一覧を取得すると、グループ default と batch のスケジュールを返す
      Given EventBridge Scheduler のグループ default に、スケジュール order-digest がある
      Given EventBridge Scheduler のグループ batch に、スケジュール nightly-report がある
      Given EventBridge Scheduler に、ほかのスケジュールは無い
      When エージェントが、グループを指定せずに、スケジュールの一覧を取得する
      Then スケジュール order-digest と nightly-report の 2 件だけが返る
