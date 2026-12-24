Feature: aws_rds_describe_db_clusters

  @req-aws_rds_describe_db_clusters-001
  Rule: aws_rds_describe_db_clusters は、RDS の DB クラスターの情報を返す

    @component-integration
    Scenario: 識別子を省略すると、すべての DB クラスターの情報を返す
      Given RDS に、状態が `available` の DB クラスター `order-cluster` と、状態が `stopped` の DB クラスター `billing-cluster` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_db_clusters", "arguments": {}}
        """
      Then 結果の `DBClusters` の `DBClusterIdentifier` が、`order-cluster` と `billing-cluster` の 2 件になる
      Then 結果の `DBClusters` の `order-cluster` の `Status` が `available` になる
      Then 結果の `DBClusters` の `billing-cluster` の `Status` が `stopped` になる

    @component-integration
    Scenario: 識別子を指定すると、その DB クラスターの情報だけを返す
      Given RDS に、状態が `available` の DB クラスター `order-cluster` と、状態が `stopped` の DB クラスター `billing-cluster` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_rds_describe_db_clusters", "arguments": {"db_cluster_identifier": "billing-cluster"}}
        """
      Then 結果の `DBClusters` の `DBClusterIdentifier` が、`billing-cluster` の 1 件だけになる
