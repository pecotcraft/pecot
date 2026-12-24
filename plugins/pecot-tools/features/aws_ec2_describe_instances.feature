Feature: aws_ec2_describe_instances

  @req-aws_ec2_describe_instances-001
  Rule: aws_ec2_describe_instances は、指定した条件に合う EC2 のインスタンスの情報を返す

    @component-integration
    Scenario: 条件を指定しないと、すべてのインスタンスの情報を返す
      Given EC2 に、`running` のインスタンス `i-0a1b2c3d4e5f60718` と `stopped` のインスタンス `i-0b2c3d4e5f6071829` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ec2_describe_instances", "arguments": {}}
        """
      Then 結果の structuredContent の `Reservations` にあるインスタンスは、次の ID と状態の 2 件になる
        """
        i-0a1b2c3d4e5f60718 running
        i-0b2c3d4e5f6071829 stopped
        """

    @component-integration
    Scenario: インスタンスの ID を指定すると、その ID のインスタンスの情報だけを返す
      Given EC2 に、`stopped` のインスタンス `i-0b2c3d4e5f6071829` と、ほかのインスタンスがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ec2_describe_instances", "arguments": {"instance_ids": ["i-0b2c3d4e5f6071829"]}}
        """
      Then 結果の structuredContent の `Reservations` にあるインスタンスは、次の ID と状態の 1 件になる
        """
        i-0b2c3d4e5f6071829 stopped
        """

    @component-integration
    Scenario: フィルタに一致するインスタンスが無いと、ツールのエラーにせず、空の配列を返す
      Given EC2 に、`running` のインスタンス `i-0a1b2c3d4e5f60718` があり、`terminated` のインスタンスは無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ec2_describe_instances", "arguments": {"filters": [{"name": "instance-state-name", "values": ["terminated"]}]}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `Reservations` が、空の配列になる

  @req-aws_ec2_describe_instances-002
  Rule: aws_ec2_describe_instances は、書式に違反するインスタンスの ID を拒否する

    @component-integration
    Scenario: インスタンスの名前を ID として指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_ec2_describe_instances", "arguments": {"instance_ids": ["web-server"]}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      Then awscli は起動されない
