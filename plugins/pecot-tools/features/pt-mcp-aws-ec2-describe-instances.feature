Feature: aws_ec2_describe_instances

  EC2 のインスタンスを一覧にするツールです。エージェントが、インスタンスの状態や構成を調べるときに使用します。

  @PT-MCP-AWS_EC2_DESCRIBE_INSTANCES-001
  Rule: aws_ec2_describe_instances は、指定した条件に合う EC2 のインスタンスの情報を返す

    @component-integration @PT-MCP-AWS_EC2_DESCRIBE_INSTANCES-001-001
    Scenario: インスタンス i-0b2c3d4e5f6071829 の情報を取得すると、停止中のそのインスタンスだけを返す
      Given EC2 に、停止中のインスタンス i-0b2c3d4e5f6071829 と、ほかのインスタンスがある
      When エージェントが、インスタンス i-0b2c3d4e5f6071829 の情報を取得する
      Then インスタンス i-0b2c3d4e5f6071829 の 1 件だけが返る
      Then インスタンス i-0b2c3d4e5f6071829 の状態が、停止中になる
