Feature: aws_s3_ls

  S3 のバケットとオブジェクトを一覧にするツールです。エージェントが、バケットにあるファイルを調べるときに使用します。

  @req-aws_s3_ls-001
  Rule: aws_s3_ls は、S3 のバケットとオブジェクトの一覧を返す

    @component-integration @scenario-aws_s3_ls-001
    Scenario: バケット example-bucket の logs/ の一覧を取得すると、直下のオブジェクトとプレフィックスを返す
      Given S3 のバケット example-bucket の logs/ の直下に、オブジェクト report.json とプレフィックス 2026/ だけがある
      When エージェントが、バケット example-bucket の logs/ の一覧を取得する
      Then 一覧が、2 件になる
      Then 一覧の 1 件に、report.json が含まれる
      Then 一覧の別の 1 件に、2026/ が含まれる

  @req-aws_s3_ls-002
  Rule: aws_s3_ls は、プレフィックスに一致するオブジェクトがバケットに存在しない場合、空の配列を返す

    @system @scenario-aws_s3_ls-002
    Scenario: オブジェクトの無いプレフィックス none/ の一覧を取得すると、空の一覧を返す
      Given S3 のバケット example-bucket に、none/ で始まるオブジェクトが無い
      When エージェントが、バケット example-bucket の none/ の一覧を取得する
      Then 操作が成功する
      Then 一覧が、空になる

    @system-integration @scenario-aws_s3_ls-003
    Scenario: バケットに無いオブジェクト no-such-key.txt の一覧を取得すると、空の一覧を返す
      Given S3 に、エージェントが一覧を取得できるバケットがある
      Given そのバケットに、no-such-key.txt で始まるオブジェクトが無い
      When エージェントが、そのバケットの no-such-key.txt の一覧を取得する
      Then 操作が成功する
      Then 一覧が、空になる
