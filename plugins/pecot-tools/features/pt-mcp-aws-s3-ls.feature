Feature: aws_s3_ls

  S3 のバケットとオブジェクトを一覧にするツールです。エージェントが、バケットにあるファイルを調べるときに使用します。

  @PT-MCP-AWS_S3_LS-001
  Rule: aws_s3_ls は、S3 のバケットとオブジェクトの一覧を返す

    @component-integration @PT-MCP-AWS_S3_LS-001-001
    Scenario: バケット example-bucket の logs/ の一覧を取得すると、直下のオブジェクトとプレフィックスを返す
      Given S3 のバケット example-bucket の logs/ の直下に、オブジェクト report.json とプレフィックス 2026/ だけがある
      When エージェントが、バケット example-bucket の logs/ の一覧を取得する
      Then 一覧が、2 件になる
      Then 一覧の 1 件に、report.json が含まれる
      Then 一覧の別の 1 件に、2026/ が含まれる

  @PT-MCP-AWS_S3_LS-002
  Rule: aws_s3_ls は、プレフィックスに一致するオブジェクトがバケットに存在しない場合、空の配列を返す

    @system @PT-MCP-AWS_S3_LS-002-001
    Scenario: オブジェクトの無いプレフィックス none/ の一覧を取得すると、空の一覧を返す
      Given S3 のバケット example-bucket に、none/ で始まるオブジェクトが無い
      When エージェントが、バケット example-bucket の none/ の一覧を取得する
      Then 操作が成功する
      Then 一覧が、空になる

    @system-integration @PT-MCP-AWS_S3_LS-002-002
    Scenario: バケットに無いオブジェクト no-such-key.txt の一覧を取得すると、空の一覧を返す
      Given S3 に、エージェントが一覧を取得できるバケットがある
      Given そのバケットに、no-such-key.txt で始まるオブジェクトが無い
      When エージェントが、そのバケットの no-such-key.txt の一覧を取得する
      Then 操作が成功する
      Then 一覧が、空になる
