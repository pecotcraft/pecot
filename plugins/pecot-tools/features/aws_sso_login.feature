Feature: aws_sso_login

  AWS SSO へのログインを開始し、承認する URL とコードを返すツールです。エージェントが、AWS の認証情報の期限が切れたときに使用します。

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

    @component-integration
    Scenario: 利用者の承認を待たずに、承認の URL とコードを返す
      Given awscli が承認の URL `https://example.awsapps.com/start/#/device` とコード `ABCD-EFGH` を出力し、利用者の承認を待つ
      Given awscli がコードを含む承認の URL `https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH` も出力する
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login", "arguments": {"profile": "dev"}}
        """
      Then 結果の structuredContent の `state` が `pending` になる
      Then 結果の structuredContent の `verificationUrl` が `https://example.awsapps.com/start/#/device` になる
      Then 結果の structuredContent の `userCode` が `ABCD-EFGH` になる
      Then 結果の `verificationUrlComplete` が `https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH` になる

  @req-aws_sso_login-002
  Rule: aws_sso_login は、承認待ちのプロファイルでは、認証を重複して開始しない

    @component-integration
    Scenario: 承認待ちのプロファイルを指定して再度呼び出すと、最初の呼び出しと同じ URL とコードを返す
      Given プロファイル `dev` の `aws_sso_login` が承認の URL とコードを返し、利用者の承認を待っている
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login", "arguments": {"profile": "dev"}}
        """
      Then 結果の structuredContent の `verificationUrl` と `userCode` が、最初の呼び出しの結果と一致する
      Then `aws sso login` の起動は最初の呼び出しの 1 件だけになる

  @req-aws_sso_login-003
  Rule: aws_sso_login は、SSO を設定していないプロファイルでは、SSO の設定方法を案内する

    @component-integration
    Scenario: SSO を設定していないプロファイルを指定すると、auth-missing になり、aws configure sso の実行を案内する
      Given プロファイル `plain` に、SSO の設定が無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login", "arguments": {"profile": "plain"}}
        """
      Then isError が true で、kind が auth-missing になる
      Then 結果の structuredContent の `detail` が `aws configure sso` を含む

  @req-aws_sso_login-004
  Rule: aws_sso_login は、awscli が承認の URL を出力せずに正常終了すると、認証の完了を返す

    @component-integration
    Scenario: awscli が URL とコードを出力せずに終了コード 0 で終了すると、state が completed になる
      Given awscli の `aws sso login` が、承認の URL とコードを出力せずに、終了コード 0 で終了する
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login", "arguments": {"profile": "dev"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `state` が `completed` になる
      Then 結果の structuredContent に `verificationUrl` と `userCode` が無い

  @req-aws_sso_login-005
  Rule: aws_sso_login は、awscli が承認の URL を出力せず、終了もしないと、タイムアウトのエラーを返す

    @component-integration
    Scenario: 承認の URL が出力されないまま 15 秒が経過すると、timeout になり、awscli のプロセスが終了する
      Given awscli の `aws sso login` が、承認の URL とコードを出力せず、終了もしない
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを呼び出し、15 秒が過ぎる
        """
        {"name": "aws_sso_login", "arguments": {"profile": "dev"}}
        """
      Then isError が true で、kind が timeout になる
      Then 結果の detail が、`aws_sso_login` をもう一度呼び出す案内を含む
      Then `aws sso login` のプロセスが終了する

  @req-aws_sso_login-006
  Rule: aws_sso_login は、複数のプロファイルのログインを並行して実行する

    @component-integration
    Scenario: 承認待ちのプロファイルがあっても、ほかのプロファイルのログインを実行できる
      Given プロファイル `dev` の `aws_sso_login` が承認の URL とコード `ABCD-EFGH` を返し、利用者の承認を待っている
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_sso_login", "arguments": {"profile": "stg"}}
        {"name": "aws_sso_login_status", "arguments": {"profile": "dev"}}
        """
      Then `stg` の `aws_sso_login` の結果が、状態 pending と、`dev` と異なるコード `JKLM-NPQR` を返す
      Then `dev` の `aws_sso_login_status` の結果が、状態 pending とコード `ABCD-EFGH` を返す

  @req-aws_sso_login-007
  Rule: aws_sso_login は、呼び出しがキャンセルされても、ログインを継続する

    @component-integration
    Scenario: 承認の URL が出力される前にキャンセルしても、aws_sso_login_status で URL とコードを取得できる
      Given クライアントの `aws_sso_login` の呼び出しが、awscli が承認の URL とコードを出力するのを待っている
      When クライアントが、その呼び出しをキャンセルする
        """
        notifications/cancelled
        """
      When awscli が URL とコードを出力した後に、クライアントが、同じ接続で `aws_sso_login_status` を呼び出す
        """
        {"name": "aws_sso_login_status", "arguments": {}}
        """
      Then 結果が、状態 pending と、その URL とコードを返す
      Then `aws sso login` のプロセスは終了していない
