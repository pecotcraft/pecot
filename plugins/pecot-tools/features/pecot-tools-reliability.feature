Feature: 信頼性

  @req-pecot-tools-reliability-001
  Rule: クライアントが aws_sso_login 以外の呼び出しをキャンセルすると、pecot-tools は awscli のプロセスを終了させる

    @system @scenario-pecot-tools-reliability-001
    Scenario: プロトコルのバージョン 2025-11-25 で実行中の呼び出しをキャンセルすると、awscli のプロセスが終了し、次の操作に応答する
      Given クライアントが、プロトコルのバージョン 2025-11-25 で接続している
      Given AWS の操作が、応答を返さない
      Given エージェントのアカウントの確認が、AWS の応答を待っている
      When クライアントが、実行中の呼び出しをキャンセルする
      Then awscli のプロセスが終了する
      Then 同じ接続で、エージェントの次の操作に応答する

    @system @scenario-pecot-tools-reliability-002
    Scenario: プロトコルのバージョン 2026-07-28 で実行中の呼び出しをキャンセルすると、awscli のプロセスが終了し、次の操作に応答する
      Given クライアントが、プロトコルのバージョン 2026-07-28 で接続している
      Given AWS の操作が、応答を返さない
      Given エージェントのアカウントの確認が、AWS の応答を待っている
      When クライアントが、実行中の呼び出しをキャンセルする
      Then awscli のプロセスが終了する
      Then 同じ接続で、エージェントの次の操作に応答する

  @req-pecot-tools-reliability-002
  Rule: pecot-tools は、SIGTERM を受信すると、awscli のプロセスを終了させて終了する

    @system @scenario-pecot-tools-reliability-003
    Scenario: 実行中の操作の無いサーバが SIGTERM を受信すると、サーバが終了する
      Given サーバが、クライアントの接続に応答している
      When クライアントが、サーバに SIGTERM を送信する
      Then サーバが、SIGTERM を受信したことを示して終了する

    @system @scenario-pecot-tools-reliability-004
    Scenario: AWS の応答を待つサーバが SIGTERM を受信すると、awscli のプロセスも終了する
      Given AWS の操作が、応答を返さない
      Given エージェントのアカウントの確認が、AWS の応答を待っている
      When クライアントが、サーバに SIGTERM を送信する
      Then サーバが、SIGTERM を受信したことを示して終了する
      Then awscli のプロセスが終了する

    @system @scenario-pecot-tools-reliability-005
    Scenario: ログインの承認を待つサーバが SIGTERM を受信すると、ログインの awscli のプロセスも終了する
      Given エージェントの開始したログインが、利用者の承認を待っている
      When クライアントが、サーバに SIGTERM を送信する
      Then サーバが、SIGTERM を受信したことを示して終了する
      Then awscli のプロセスが終了する

  @req-pecot-tools-reliability-003
  Rule: クライアントが接続を閉じると、pecot-tools は awscli のプロセスを終了させて終了する

    @system @scenario-pecot-tools-reliability-006
    Scenario: 実行中の操作の無いサーバとの接続を閉じると、サーバがすぐに終了する
      Given クライアントが、pecot-tools に接続している
      When クライアントが、接続を閉じる
      Then サーバが、すぐ正常に終了する

    @system @scenario-pecot-tools-reliability-007
    Scenario: ログインの承認を待つサーバとの接続を閉じると、ログインの awscli のプロセスとサーバが終了する
      Given エージェントの開始したログインが、利用者の承認を待っている
      When クライアントが、接続を閉じる
      Then サーバが、すぐ正常に終了する
      Then awscli のプロセスが終了する

  @req-pecot-tools-reliability-004
  Rule: pecot-tools は、120 秒を超えた awscli の実行を打ち切る

    @component-integration @scenario-pecot-tools-reliability-008
    Scenario: AWS の応答が無いまま 120 秒を過ぎると、awscli のプロセスが終了し、タイムアウトを伝えるエラーになる
      Given AWS の操作が、応答を返さない
      When エージェントが、アカウントを確認し、120 秒が過ぎる
      Then タイムアウトを伝えるエラーになる
      Then awscli のプロセスが終了する

  @req-pecot-tools-reliability-005
  Rule: pecot-tools は、呼び出しがエラーになっても接続を閉じない

    @component-integration @scenario-pecot-tools-reliability-009
    Scenario: awscli の不足・認証情報の期限切れ・出力の上限の超過が発生した後でも、アカウントを確認できる
      Given 同じ接続で、awscli の不足・認証情報の期限切れ・出力の上限の超過が、順に発生している
      Given AWS の操作が、応答を返す状態に戻っている
      When エージェントが、アカウントを確認する
      Then 操作が成功する

    @component-integration @scenario-pecot-tools-reliability-010
    Scenario: タイムアウトが発生した後でも、アカウントを確認できる
      Given 同じ接続で、タイムアウトが発生している
      Given AWS の操作が、応答を返す状態に戻っている
      When エージェントが、アカウントを確認する
      Then 操作が成功する

    @component-integration @scenario-pecot-tools-reliability-011
    Scenario: 認証情報の不足でログインが失敗した後でも、ログインをもう一度開始すると、承認待ちになる
      Given 同じ接続で、ログインの開始が、認証情報の不足で失敗している
      Given IAM Identity Center が、承認の URL とコードを発行できる状態に戻っている
      When エージェントが、ログインを開始する
      Then 操作が成功する
      Then ログインが、利用者の承認待ちになる
      Then コード ABCD-EFGH が返る
