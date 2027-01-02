Feature: aws_rds_describe_db_instances

  RDS の DB インスタンスを一覧にするツールです。エージェントが、DB インスタンスの状態や接続先を調べるときに使用します。

  @PT-MCP-AWS_RDS_DESCRIBE_DB_INSTANCES-001
  Rule: aws_rds_describe_db_instances は、DB インスタンスの構成と状態を返す

    @component-integration @PT-MCP-AWS_RDS_DESCRIBE_DB_INSTANCES-001-001
    Scenario: DB インスタンスの一覧を取得すると、order-db と report-db の構成と状態を返す
      Given RDS に、クラスが db.t4g.medium で、利用可能な DB インスタンス order-db がある
      Given RDS に、クラスが db.t4g.large で、停止中の DB インスタンス report-db がある
      When エージェントが、DB インスタンスの一覧を取得する
      Then DB インスタンス order-db と report-db の 2 件が返る
      Then DB インスタンス order-db のクラスが、db.t4g.medium になる
      Then DB インスタンス order-db の状態が、利用可能になる
      Then DB インスタンス report-db の状態が、停止中になる
