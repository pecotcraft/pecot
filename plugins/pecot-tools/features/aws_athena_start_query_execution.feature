Feature: aws_athena_start_query_execution

  @req-aws_athena_start_query_execution-001
  Rule: aws_athena_start_query_execution は、参照専用のクエリを開始し、クエリの ID を返す

    @component-integration
    Scenario: SELECT・WITH・SHOW・DESCRIBE・EXPLAIN のクエリを指定すると、開始したクエリの ID を返す
      Given Athena が、開始したクエリの ID として `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` を返す
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "WITH t AS (SELECT 1 AS n) SELECT n FROM t"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SHOW TABLES"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "DESCRIBE orders"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "EXPLAIN SELECT 1"}}
        """
      Then Athena が指定した 5 つのクエリを行の順に受け取る
      Then どの結果も isError が無い
      Then どの結果も structuredContent の `QueryExecutionId` が `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` になる

  @req-aws_athena_start_query_execution-002
  Rule: aws_athena_start_query_execution は、参照専用と確認できないクエリを拒否する

    @component-integration
    Scenario: データやテーブルを変更するクエリを指定すると、not-allowed になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "DROP TABLE orders"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "INSERT INTO orders VALUES (1)"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "CREATE TABLE snapshot AS SELECT * FROM orders"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "UNLOAD (SELECT * FROM orders) TO 's3://bucket/prefix/'"}}
        """
      Then どの結果も isError が true で、kind が not-allowed になる
      Then awscli は起動されない

    @component-integration
    Scenario: EXPLAIN ANALYZE で INSERT を実行するクエリを指定すると、not-allowed になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "EXPLAIN ANALYZE INSERT INTO orders VALUES (1)"}}
        """
      Then isError が true で、kind が not-allowed になる
      Then awscli は起動されない

    @component-integration
    Scenario: 閉じていない引用符・コメントと、空のクエリは、not-allowed になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 'abc"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "/* SELECT 1"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": ""}}
        """
      Then どの結果も isError が true で、kind が not-allowed になる
      Then awscli は起動されない

  @req-aws_athena_start_query_execution-003
  Rule: aws_athena_start_query_execution は、複数の文の実行を拒否する

    @component-integration
    Scenario: 2 つの文を ; でつなぐと、どちらも SELECT でも、not-allowed になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1; DROP TABLE orders"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1; SELECT 2"}}
        """
      Then どの結果も isError が true で、kind が not-allowed になる
      Then どの結果の detail も複数の文を指定できないことを説明する
      Then awscli は起動されない

  @req-aws_athena_start_query_execution-004
  Rule: aws_athena_start_query_execution は、catalog だけの指定を拒否する

    @component-integration
    Scenario: catalog だけを指定すると、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "catalog": "awsdatacatalog"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が catalog を database と一緒に指定することを説明する
      Then awscli は起動されない

  @req-aws_athena_start_query_execution-005
  Rule: aws_athena_start_query_execution は、使用できない文字を含む値を拒否する

    @component-integration
    Scenario: database・catalog の値が , = { } のどれかを含むか、output_location の値が , { } のどれかを含むと、invalid-input になる
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "database": "analytics,Catalog=injected"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "database": "a=b"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "database": "a{b"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "database": "a}b"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "database": "analytics", "catalog": "x,y"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://b/p,ExpectedBucketOwner=123456789012"}}
        """
      Then どの結果も isError が true で、kind が invalid-input になる
      Then どの結果の detail も拒否した入力の名前を含む
      Then awscli は起動されない

    @component-integration
    Scenario: 出力先が = と , を含むと、使用できない文字として = を案内しない
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://bucket/dt=2026-01/,ExpectedBucketOwner=123456789012"}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の detail が、output_location に使用できない文字として `,`・`{`・`}` だけを示す
      Then awscli は起動されない

  @req-aws_athena_start_query_execution-006
  Rule: aws_athena_start_query_execution は、= を含む S3 の出力先を受け付ける

    @component-integration
    Scenario: = を含む出力先を指定すると、クエリを開始し、クエリの ID を返す
      Given Athena が、開始したクエリの ID として `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` を返す
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://bucket/dt=2026-01/"}}
        {"name": "aws_athena_start_query_execution", "arguments": {"query_string": "SELECT 1", "output_location": "s3://bucket/year=2026/month=01/"}}
        """
      Then Athena が、指定した 2 つの出力先を行の順に受け取る
      Then どの結果も isError が無い
      Then どの結果も structuredContent の `QueryExecutionId` が `b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e` になる
