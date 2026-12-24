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

  @req-aws_s3_ls-002
  Rule: aws_s3_ls は、プレフィックスに一致するオブジェクトがバケットに存在しない場合、空の配列を返す

    @system
    Scenario: バケットに存在しないプレフィックスを指定すると、空の配列を返す
      Given S3 のバケット `example-bucket` に、キーが `none/` で始まるオブジェクトが無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_s3_ls", "arguments": {"s3_uri": "s3://example-bucket/none/"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `lines` が、空の配列になる

    @system-integration
    Scenario: バケットに存在しないオブジェクトのキーを指定すると、空の配列を返す
      Given pecot のプロファイルに、テスト用アカウントのテストの資源だけを操作できるロールの資格情報がある
      Given テスト用アカウントのバケットに、キーが `no-such-key.txt` で始まるオブジェクトが無い
      When 利用者のエージェントが、MCP のクライアントから、テスト用アカウントのバケットを指定した次の入力でツールを呼び出す
        """
        {"name": "aws_s3_ls", "arguments": {"profile": "pecot", "s3_uri": "s3://pecot-ci-aws-reader-athena-<アカウント>-<リージョン>/no-such-key.txt"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `lines` が、空の配列になる
