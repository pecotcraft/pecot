Feature: aws_scheduler_get_schedule

  EventBridge Scheduler のスケジュールの設定を返すツールです。エージェントが、スケジュールの実行の日時や対象を調べるときに使用します。

  @PT-MCP-AWS_SCHEDULER_GET_SCHEDULE-001
  Rule: aws_scheduler_get_schedule は、指定した名前のスケジュールの定義を返す

    @component-integration @PT-MCP-AWS_SCHEDULER_GET_SCHEDULE-001-001
    Scenario: グループ batch のスケジュール order-digest の定義を取得すると、毎日 9 時の実行と対象の関数を返す
      Given EventBridge Scheduler のグループ batch に、毎日 9 時に実行するスケジュール order-digest がある
      Given スケジュール order-digest のタイムゾーンが Asia/Tokyo で、実行の対象が Lambda の関数 order-notifier になっている
      When エージェントが、グループ batch のスケジュール order-digest の定義を取得する
      Then グループ batch のスケジュール order-digest の定義が返る
      Then 実行の時刻が、毎日 9 時になる
      Then タイムゾーンが、Asia/Tokyo になる
      Then 実行の対象が、関数 order-notifier になる
