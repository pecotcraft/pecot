@system-integration
Feature: pecot-tools

  @req-pecot-tools-aws-read-001
  Rule: pecot-tools は、指定したプロファイルの資格情報で AWS の読み取りを実行し、その結果を返す

    Scenario: pecot-tools のサーバの aws_s3_ls を呼ぶと、エラー無くバケットの一覧を返す
      Given pecot のプロファイルに、バケットの一覧だけを読める AWS の資格情報がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_s3_ls", "arguments": {"profile": "pecot"}}
        """
      Then pecot-tools の aws_s3_ls が isError でなく、バケットの一覧を返す

  @req-pecot-tools-aws-read-002
  Rule: pecot-tools は、資格情報に権限の無い操作を、権限が無いことを示すエラーとして返す

    Scenario: 同じ資格情報で Lambda の関数の一覧を呼ぶと、権限が無いとして拒まれる
      Given pecot のプロファイルに、バケットの一覧だけを読める AWS の資格情報がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_lambda_list_functions", "arguments": {"profile": "pecot"}}
        """
      Then pecot-tools の aws_lambda_list_functions が isError になり、権限が無いことを示す

  @req-pecot-tools-aws-read-003
  Rule: pecot-tools は、AWS に受け付けられない認証情報の失敗を、アクセスキーかプロファイルを確かめる案内として返す

    Scenario: 無効なアクセスキーのプロファイルで aws_s3_ls を呼ぶと、キーかプロファイルを確かめる案内を返す
      Given invalid のプロファイルに、AWS に存在しないアクセスキーとシークレットが直に置かれ、SSO の設定は無い
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_s3_ls", "arguments": {"profile": "invalid"}}
        """
      Then pecot-tools の aws_s3_ls が isError になり、アクセスキーかプロファイルを確かめるよう案内する
      And 結果の kind が auth-invalid になる
