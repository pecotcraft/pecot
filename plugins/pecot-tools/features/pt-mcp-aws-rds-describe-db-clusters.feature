Feature: aws_rds_describe_db_clusters

  RDS の DB クラスターを一覧にするツールです。エージェントが、クラスターの状態や構成を調べるときに使用します。

  @PT-MCP-AWS_RDS_DESCRIBE_DB_CLUSTERS-001
  Rule: aws_rds_describe_db_clusters は、RDS の DB クラスターの情報を返す

    @component-integration @PT-MCP-AWS_RDS_DESCRIBE_DB_CLUSTERS-001-001
    Scenario: DB クラスターの一覧を取得すると、order-cluster と billing-cluster の状態を返す
      Given RDS に、利用可能な DB クラスター order-cluster と、停止中の DB クラスター billing-cluster がある
      When エージェントが、DB クラスターの一覧を取得する
      Then DB クラスター order-cluster と billing-cluster の 2 件が返る
      Then DB クラスター order-cluster の状態が、利用可能になる
      Then DB クラスター billing-cluster の状態が、停止中になる
