Feature: aws_sso_login_status

  AWS SSO へのログインの状態を返すツールです。エージェントが、利用者によるログインの承認の完了を確認するときに使用します。

  @req-aws_sso_login_status-001
  Rule: aws_sso_login_status は、aws_sso_login で開始したログインの状態を返す

    @component-integration
    Scenario: 利用者がログインを承認する前に呼び出すと、状態 pending を返す
      Given 利用者のエージェントが `aws_sso_login` でログインを開始し、利用者はそのログインをまだ承認していない
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login_status", "arguments": {}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `state` が `pending` になる

    @component-integration
    Scenario: 利用者がログインを承認した後に呼び出すと、状態 completed を返す
      Given 利用者のエージェントが `aws_sso_login` でログインを開始し、利用者がそのログインを承認して、ログインが完了している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login_status", "arguments": {}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `state` が `completed` になる

    @component-integration
    Scenario: ログインが失敗した後に呼び出すと、状態 failed と失敗の原因を返す
      Given SSO の設定が無いプロファイル `plain` で、`aws_sso_login` のログインが失敗している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login_status", "arguments": {"profile": "plain"}}
        """
      Then isError が true で、kind が auth-missing になる
      Then 結果の structuredContent の `state` が `failed` になる
      Then 結果の structuredContent の `log` が `Missing the following required SSO configuration` を含む

  @req-aws_sso_login_status-002
  Rule: aws_sso_login_status は、制限時間内に承認されないログインを失敗として返す

    @component-integration
    Scenario: ログインの開始から 10 分が過ぎても承認されないと、timeout になる
      Given `aws_sso_login` でログインを開始してから、利用者がそのログインを承認しないまま 10 分が過ぎている
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login_status", "arguments": {}}
        """
      Then isError が true で、kind が timeout になる
      Then 結果の structuredContent の `state` が `timed-out` になる

  @req-aws_sso_login_status-003
  Rule: aws_sso_login_status は、ログインを開始する前の呼び出しをエラーにする

    @component-integration
    Scenario: aws_sso_login を呼び出す前に呼び出すと、invalid-input になる
      Given 利用者のエージェントが、`aws_sso_login` をまだ呼び出していない
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login_status", "arguments": {}}
        """
      Then isError が true で、kind が invalid-input になる
      Then 結果の structuredContent の `detail` が、先に `aws_sso_login` を呼び出す案内を含む
      Then awscli は起動されない
