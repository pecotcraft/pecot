Feature: aws_rds_describe_events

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

    @component-integration
    Scenario: 直近 60 分にイベントが発生していないと、ツールのエラーにせず、空の Events を返す
      Given RDS に、直近 60 分以内に発生したイベントが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_events", "arguments": {"duration": 60}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `Events` が空の配列になる

  @req-aws_rds_describe_events-002
  Rule: aws_rds_describe_events は、開始・終了の日時と duration の同時の指定を拒否する

    @component-integration
    Scenario: start_time か end_time を duration と同時に指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_events", "arguments": {"start_time": "2026-09-01T00:00:00Z", "duration": 60}}
        {"name": "aws_rds_describe_events", "arguments": {"end_time": "2026-09-01T01:00:00Z", "duration": 60}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      Then どの結果の detail も、同時に指定した 2 つの入力の名前を含む
      Then awscli は起動されない
