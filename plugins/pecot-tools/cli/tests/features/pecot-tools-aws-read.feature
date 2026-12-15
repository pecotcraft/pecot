@system
Feature: pecot-tools

  @req-001
  Rule: 利用者がログインしなくても、AWS の読み取りのシナリオが流れる

    Scenario: pecot-tools のサーバの aws_s3_ls を呼ぶと、エラー無くバケットの一覧を返す
      Given pecot のプロファイルに、バケットの一覧だけを読める AWS の資格情報がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_s3_ls", "arguments": {"profile": "pecot"}}
        """
      Then pecot-tools の aws_s3_ls が isError でなく、バケットの一覧を返す

  @req-002
  Rule: その資格情報では、バケットの一覧のほかの操作が拒まれる

    Scenario: 同じ資格情報で Lambda の関数の一覧を呼ぶと、権限が無いとして拒まれる
      Given pecot のプロファイルに、バケットの一覧だけを読める AWS の資格情報がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_lambda_list_functions", "arguments": {"profile": "pecot"}}
        """
      Then pecot-tools の aws_lambda_list_functions が isError になり、権限が無いことを示す
