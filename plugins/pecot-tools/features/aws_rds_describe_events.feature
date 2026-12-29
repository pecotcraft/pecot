Feature: aws_rds_describe_events

  RDS のイベントの履歴を返すツールです。エージェントが、停止やフェイルオーバーの発生を調べるときに使用します。

  @req-aws_rds_describe_events-001
  Rule: aws_rds_describe_events は、RDS のイベントを返す

    @component-integration
    Scenario: 引数を指定せずに呼び出すと、イベントの発生元とメッセージを返す
      Given RDS に、直近 60 分以内に発生した、DB インスタンス `order-db` の `DB instance stopped` のイベントがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_events", "arguments": {}}
        """
      Then 結果の structuredContent の `Events` の 1 件目の `SourceIdentifier` が `order-db` になる
      Then 結果の structuredContent の `Events` の 1 件目の `Message` が `DB instance stopped` になる
