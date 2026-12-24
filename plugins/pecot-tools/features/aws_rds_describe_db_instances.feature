Feature: aws_rds_describe_db_instances

  @req-aws_rds_describe_db_instances-001
  Rule: aws_rds_describe_db_instances は、DB インスタンスの構成と状態を返す

    @component-integration
    Scenario: 識別子を指定しないと、すべての DB インスタンスを返す
      Given RDS に、クラス `db.t4g.medium`、状態 `available` の DB インスタンス `order-db` がある
      Given RDS に、クラス `db.t4g.large`、状態 `stopped` の DB インスタンス `report-db` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_db_instances", "arguments": {}}
        """
      Then 結果の structuredContent の `DBInstances` が、`order-db` と `report-db` の 2 件になる
      Then 結果の structuredContent の `DBInstances` で、`order-db` の `DBInstanceClass` が `db.t4g.medium` になる
      Then 結果の structuredContent の `DBInstances` で、`order-db` の `DBInstanceStatus` が `available` になる
      Then 結果の structuredContent の `DBInstances` で、`report-db` の `DBInstanceStatus` が `stopped` になる

    @component-integration
    Scenario: 識別子を指定すると、その DB インスタンスだけを返す
      Given RDS に、クラス `db.t4g.medium`、状態 `available` の DB インスタンス `order-db` がある
      Given RDS に、クラス `db.t4g.large`、状態 `stopped` の DB インスタンス `report-db` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_db_instances", "arguments": {"db_instance_identifier": "report-db"}}
        """
      Then 結果の structuredContent の `DBInstances` が、`report-db` の 1 件になる
