Feature: aws_ec2_describe_instances

  EC2 のインスタンスを一覧にするツールです。エージェントが、インスタンスの状態や構成を調べるときに使用します。

  @req-aws_ec2_describe_instances-001
  Rule: aws_ec2_describe_instances は、指定した条件に合う EC2 のインスタンスの情報を返す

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
