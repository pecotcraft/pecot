Feature: aws_sso_login_status

  AWS SSO へのログインの状態を返すツールです。エージェントが、利用者によるログインの承認の完了を確認するときに使用します。

  @PT-MCP-AWS_SSO_LOGIN_STATUS-001
  Rule: aws_sso_login_status は、aws_sso_login で開始したログインの状態を返す

    @component-integration @PT-MCP-AWS_SSO_LOGIN_STATUS-001-001
    Scenario: 利用者の承認の前にログインの状態を確認すると、承認待ちを返す
      Given エージェントの開始したログインを、利用者がまだ承認していない
      When エージェントが、ログインの状態を確認する
      Then 操作が成功する
      Then ログインが、利用者の承認待ちになる

    @component-integration @PT-MCP-AWS_SSO_LOGIN_STATUS-001-002
    Scenario: 利用者の承認の後にログインの状態を確認すると、完了を返す
      Given エージェントの開始したログインを、利用者が承認している
      When エージェントが、ログインの状態を確認する
      Then 操作が成功する
      Then ログインが完了している

    @component-integration @PT-MCP-AWS_SSO_LOGIN_STATUS-001-003
    Scenario: SSO の設定が無いために失敗したログインの状態を確認すると、失敗と原因を返す
      Given SSO の設定が無いプロファイル plain のログインが、失敗している
      When エージェントが、プロファイル plain のログインの状態を確認する
      Then 認証情報の不足を伝えるエラーになる
      Then ログインが失敗している
      Then 失敗の原因として、SSO の設定の不足が返る

  @PT-MCP-AWS_SSO_LOGIN_STATUS-002
  Rule: aws_sso_login_status は、制限時間内に承認されないログインを失敗として返す

    @component-integration @PT-MCP-AWS_SSO_LOGIN_STATUS-002-001
    Scenario: 利用者の承認が無いまま制限時間の過ぎたログインの状態を確認すると、タイムアウトを伝える
      Given エージェントの開始したログインを、利用者が承認しないまま、制限時間が過ぎている
      When エージェントが、ログインの状態を確認する
      Then タイムアウトを伝えるエラーになる
      Then ログインが時間切れになっている

  @PT-MCP-AWS_SSO_LOGIN_STATUS-003
  Rule: aws_sso_login_status は、ログインを開始する前の呼び出しをエラーにする

    @component-integration @PT-MCP-AWS_SSO_LOGIN_STATUS-003-001
    Scenario: ログインを開始する前にログインの状態を確認すると、入力の誤りを伝え、先にログインを開始するよう案内する
      Given エージェントが、ログインをまだ開始していない
      When エージェントが、ログインの状態を確認する
      Then 入力の誤りを伝えるエラーになる
      Then 先にログインを開始するよう案内される
      Then AWS に要求が送信されない
