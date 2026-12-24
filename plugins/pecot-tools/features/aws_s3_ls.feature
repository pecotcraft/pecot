Feature: aws_s3_ls

  @req-aws_s3_ls-001
  Rule: aws_s3_ls は、S3 のバケットとオブジェクトの一覧を返す

    @component-integration
    Scenario: プレフィックスを指定すると、その直下のオブジェクトとプレフィックスを、1 行を 1 要素にして返す
      Given S3 の `s3://example-bucket/logs/` の直下に、オブジェクト `report.json` とプレフィックス `2026/` だけがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "s3://example-bucket/logs/"}}
        """
      Then 結果の structuredContent の `lines` が 2 要素になる
      Then `lines` の 1 つの要素が `report.json` を含む
      Then `lines` の別の要素が `2026/` を含む

    @component-integration
    Scenario: s3_uri を省略すると、バケットの一覧を、1 行を 1 要素にして返す
      Given AWS アカウントに、S3 のバケット `example-bucket` と `example-logs` だけがある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_s3_ls", "arguments": {}}
        """
      Then 結果の structuredContent の `lines` が 2 要素になる
      Then `lines` の 1 つの要素が `example-bucket` を含む
      Then `lines` の別の要素が `example-logs` を含む
