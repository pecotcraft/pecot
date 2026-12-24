Feature: aws_sso_login

  @req-aws_sso_login-001
  Rule: pecot-tools の aws_sso_login は、IAM Identity Center のデバイス認証を始め、承認待ちの状態と承認の URL を返す

    @system-integration
    Scenario: aws_sso_login を呼ぶと、承認待ちの状態と承認の URL を返す
      Given sso のプロファイルに、テスト用アカウントの IAM Identity Center の設定がある
      When build した pecot-tools のサーバのツールを、MCP のクライアントから次の入力で呼ぶ
        """
        {"name": "aws_sso_login", "arguments": {"profile": "sso"}}
        """
      Then 状態が pending で、承認の URL を返す
      And 続けて aws_sso_login_status を呼ぶと、状態が pending で返る
