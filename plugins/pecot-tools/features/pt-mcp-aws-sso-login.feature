Feature: aws_sso_login

  AWS SSO へのログインを開始し、承認する URL とコードを返すツールです。エージェントが、AWS の認証情報の期限が切れたときに使用します。

  @PT-MCP-AWS_SSO_LOGIN-001
  Rule: pecot-tools の aws_sso_login は、IAM Identity Center のデバイス認証を始め、承認待ちの状態と承認の URL を返す

    @system-integration @PT-MCP-AWS_SSO_LOGIN-001-001
    Scenario: IAM Identity Center を設定したプロファイルのログインを開始すると、承認待ちの状態と承認の URL を返す
      Given プロファイル sso に、IAM Identity Center の設定がある
      When エージェントが、プロファイル sso のログインを開始する
      Then ログインが、利用者の承認待ちになる
      Then 承認の URL が返る
      Then ログインの状態を確認しても、利用者の承認待ちになっている

    @component-integration @PT-MCP-AWS_SSO_LOGIN-001-002
    Scenario: プロファイル dev のログインを開始すると、利用者の承認を待たずに、承認の URL とコード ABCD-EFGH を返す
      Given IAM Identity Center が、承認の URL とコード ABCD-EFGH を発行し、利用者の承認を待つ
      Given IAM Identity Center が、コードを入力せずに承認できる URL も発行する
      When エージェントが、プロファイル dev のログインを開始する
      Then ログインが、利用者の承認待ちになる
      Then 承認の URL が返る
      Then コード ABCD-EFGH が返る
      Then コードを入力せずに承認できる URL が返る

  @PT-MCP-AWS_SSO_LOGIN-002
  Rule: aws_sso_login は、承認待ちのプロファイルでは、認証を重複して開始しない

    @component-integration @PT-MCP-AWS_SSO_LOGIN-002-001
    Scenario: 承認を待っているプロファイル dev のログインをもう一度開始すると、最初と同じ URL とコードを返す
      Given プロファイル dev のログインが、利用者の承認を待っている
      When エージェントが、プロファイル dev のログインをもう一度開始する
      Then 最初のログインと同じ承認の URL とコードが返る
      Then 新しいログインは開始されない

  @PT-MCP-AWS_SSO_LOGIN-003
  Rule: aws_sso_login は、SSO を設定していないプロファイルでは、SSO の設定方法を案内する

    @component-integration @PT-MCP-AWS_SSO_LOGIN-003-001
    Scenario: SSO を設定していないプロファイル plain のログインを開始すると、認証情報の不足を伝え、SSO の設定を案内する
      Given プロファイル plain に、SSO の設定が無い
      When エージェントが、プロファイル plain のログインを開始する
      Then 認証情報の不足を伝えるエラーになる
      Then SSO を設定するよう案内される

  @PT-MCP-AWS_SSO_LOGIN-004
  Rule: aws_sso_login は、awscli が承認の URL を出力せずに正常終了すると、認証の完了を返す

    @component-integration @PT-MCP-AWS_SSO_LOGIN-004-001
    Scenario: 以前の承認が有効なプロファイル dev のログインを開始すると、承認を求めずに、ログインの完了を返す
      Given プロファイル dev の以前のログインの承認が、まだ有効になっている
      When エージェントが、プロファイル dev のログインを開始する
      Then 操作が成功する
      Then ログインが完了している
      Then 承認の URL とコードは返らない

  @PT-MCP-AWS_SSO_LOGIN-005
  Rule: aws_sso_login は、awscli が承認の URL を出力せず、終了もしないと、タイムアウトのエラーを返す

    @component-integration @PT-MCP-AWS_SSO_LOGIN-005-001
    Scenario: 承認の URL が発行されないまま制限時間が過ぎると、タイムアウトを伝え、開始したログインを終了する
      Given IAM Identity Center が、承認の URL を発行しない
      When エージェントが、プロファイル dev のログインを開始し、制限時間が過ぎる
      Then タイムアウトを伝えるエラーになる
      Then ログインをもう一度開始するよう案内される
      Then 開始したログインが終了する

  @PT-MCP-AWS_SSO_LOGIN-006
  Rule: aws_sso_login は、複数のプロファイルのログインを並行して実行する

    @component-integration @PT-MCP-AWS_SSO_LOGIN-006-001
    Scenario: プロファイル dev のログインの承認を待つ間も、プロファイル stg のログインを開始できる
      Given プロファイル dev のログインが、コード ABCD-EFGH の承認を待っている
      When エージェントが、プロファイル stg のログインを開始する
      When エージェントが、プロファイル dev のログインの状態を確認する
      Then プロファイル stg の開始したログインが、dev と異なるコード JKLM-NPQR の承認待ちになる
      Then プロファイル dev の確認したログインが、コード ABCD-EFGH の承認待ちになる

  @PT-MCP-AWS_SSO_LOGIN-007
  Rule: aws_sso_login は、呼び出しがキャンセルされても、ログインを継続する

    @component-integration @PT-MCP-AWS_SSO_LOGIN-007-001
    Scenario: 承認の URL の発行の前にログインの開始をキャンセルしても、ログインの状態から URL とコードを取得できる
      Given エージェントの開始したログインが、承認の URL とコードの発行を待っている
      When クライアントが、実行中の呼び出しをキャンセルする
      When エージェントが、承認の URL とコードの発行の後に、ログインの状態を確認する
      Then ログインが、利用者の承認待ちになる
      Then 承認の URL が返る
      Then コード ABCD-EFGH が返る
      Then 開始したログインは終了していない
