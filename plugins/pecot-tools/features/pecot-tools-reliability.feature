Feature: 信頼性

  @req-pecot-tools-reliability-001
  Rule: クライアントが aws_sso_login 以外の呼び出しをキャンセルすると、pecot-tools は awscli のプロセスを終了させる

    @system
    Scenario: protocolVersion が 2025-11-25 の接続で、awscli の実行中にキャンセルすると、awscli のプロセスが終了し、その後の呼び出しに応答する
      Given クライアントが、protocolVersion が 2025-11-25 の接続で、サーバに接続している
      Given awscli が、応答を返さず、終了もしない
      Given クライアントの `aws_sts_get_caller_identity` の呼び出しが、awscli の終了を待っている
      When クライアントが、その呼び出しをキャンセルする
        """
        notifications/cancelled
        """
      Then awscli のプロセスが 5 秒以内に終了する
      Then 同じ接続で `aws_sso_login_status` を `{}` で呼び出すと、kind が invalid-input の結果を返す

    @system
    Scenario: protocolVersion が 2026-07-28 の接続で、awscli の実行中にキャンセルすると、awscli のプロセスが終了し、その後の呼び出しに応答する
      Given クライアントが、protocolVersion が 2026-07-28 の接続で、サーバに接続している
      Given awscli が、応答を返さず、終了もしない
      Given クライアントの `aws_sts_get_caller_identity` の呼び出しが、awscli の終了を待っている
      When クライアントが、その呼び出しをキャンセルする
        """
        notifications/cancelled
        """
      Then awscli のプロセスが 5 秒以内に終了する
      Then 同じ接続で `aws_sso_login_status` を `{}` で呼び出すと、kind が invalid-input の結果を返す

  @req-pecot-tools-reliability-002
  Rule: pecot-tools は、SIGTERM を受信すると、awscli のプロセスを終了させて終了する

    @system
    Scenario: SIGTERM を受信すると、終了コード 143 で終了する
      Given サーバが、クライアントの `initialize` に応答している
      When クライアントが、サーバに SIGTERM を送る
        """
        SIGTERM
        """
      Then サーバが終了コード 143 で終了する

    @system
    Scenario: awscli の実行中に SIGTERM を受信すると、awscli のプロセスも終了する
      Given `aws_sts_get_caller_identity` の呼び出しが、応答を返さない awscli の終了を待っている
      When クライアントが、サーバに SIGTERM を送る
        """
        SIGTERM
        """
      Then サーバが終了コード 143 で終了する
      Then awscli のプロセスが 5 秒以内に終了する

    @system
    Scenario: SSO のログインの承認を待つ間に SIGTERM を受信すると、ログインの awscli のプロセスも終了する
      Given `aws_sso_login` が承認待ちの状態を返し、`aws sso login` のプロセスが承認を待っている
      When クライアントが、サーバに SIGTERM を送る
        """
        SIGTERM
        """
      Then サーバが終了コード 143 で終了する
      Then `aws sso login` のプロセスが 5 秒以内に終了する

  @req-pecot-tools-reliability-003
  Rule: クライアントが接続を閉じると、pecot-tools は awscli のプロセスを終了させて終了する

    @system
    Scenario: クライアントが接続を閉じると、SIGTERM を待たずに終了する
      Given MCP のクライアントが、pecot-tools のサーバに接続している
      When クライアントが、サーバの標準入力を閉じる
        """
        EOF
        """
      Then サーバが 2 秒未満で、終了コード 0 で終了する

    @system
    Scenario: SSO のログインの承認を待つ間に接続を閉じても、ログインの awscli のプロセスを終了させてから、終了する
      Given `aws_sso_login` が承認待ちの状態を返し、`aws sso login` のプロセスが承認を待っている
      When クライアントが、サーバの標準入力を閉じる
        """
        EOF
        """
      Then サーバが 2 秒未満で、終了コード 0 で終了する
      Then `aws sso login` のプロセスが 5 秒以内に終了する

  @req-pecot-tools-reliability-004
  Rule: pecot-tools は、120 秒を超えた awscli の実行を打ち切る

    @component-integration
    Scenario: awscli の実行が 120 秒を超えると、awscli のプロセスが終了し、timeout になる
      Given awscli が、応答を返さず、終了もしない
      When クライアントが、`aws_sts_get_caller_identity` を呼び出し、120 秒が過ぎる
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then isError が true で、kind が timeout になる
      Then awscli のプロセスが終了する

  @req-pecot-tools-reliability-005
  Rule: pecot-tools は、呼び出しがエラーになっても接続を閉じない

    @component-integration
    Scenario: awscli-missing と auth-expired の失敗と、256 KiB を超える出力の後でも、その後の呼び出しが成功する
      Given 同じ接続で、kind が awscli-missing の失敗、kind が auth-expired の失敗、truncated が true の結果が、順に返っている
      When awscli が JSON を出力する状態にしてから、クライアントが `aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then 結果に isError が無い

    @component-integration
    Scenario: timeout の失敗の後でも、その後の呼び出しが成功する
      Given 同じ接続で、kind が timeout の失敗が返っている
      When awscli が JSON を出力する状態にしてから、クライアントが `aws_sts_get_caller_identity` を呼び出す
        """
        {"name": "aws_sts_get_caller_identity", "arguments": {}}
        """
      Then 結果に isError が無い

    @component-integration
    Scenario: aws_sso_login が失敗しても、もう一度呼び出すと承認待ちの状態を返す
      Given `aws_sso_login` が、kind が auth-missing の失敗を返している
      When クライアントが、同じ接続で `aws_sso_login` をもう一度呼び出す
        """
        {"name": "aws_sso_login", "arguments": {}}
        """
      Then isError が無く、state が pending で、userCode を返す
