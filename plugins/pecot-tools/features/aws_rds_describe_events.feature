Feature: aws_rds_describe_events

  RDS のイベントの履歴を返すツールです。エージェントが、停止やフェイルオーバーの発生を調べるときに使用します。

  @req-aws_rds_describe_events-001
  Rule: aws_rds_describe_events は、RDS のイベントを返す

    @component-integration @scenario-aws_rds_describe_events-001
    Scenario: 直近のイベントを取得すると、DB インスタンス order-db の停止のイベントを返す
      Given RDS に、直近 60 分以内に発生した、DB インスタンス order-db の「DB instance stopped」のイベントがある
      When エージェントが、RDS の直近のイベントを取得する
      Then DB インスタンス order-db のイベントが返る
      Then イベントのメッセージが、「DB instance stopped」になる
