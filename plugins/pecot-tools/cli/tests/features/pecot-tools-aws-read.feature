@e2e
Feature: pecot-tools

  Scenario: pecot-tools のサーバの aws_s3_ls を呼ぶと、エラー無くバケットの一覧を返す
    Given 流す先に手元のディレクトリを使う
    And 端末が pecot のプロファイルで AWS にログインしている
    When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
      """
      {"name": "aws_s3_ls", "arguments": {"profile": "pecot"}}
      """
    Then pecot-tools の aws_s3_ls が isError でなく、バケットの一覧を返す
