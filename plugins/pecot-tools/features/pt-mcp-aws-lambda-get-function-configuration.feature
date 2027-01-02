Feature: aws_lambda_get_function_configuration

  Lambda の関数の設定を返すツールです。エージェントが、関数のランタイムやタイムアウトの値を調べるときに使用します。

  @PT-MCP-AWS_LAMBDA_GET_FUNCTION_CONFIGURATION-001
  Rule: aws_lambda_get_function_configuration は、指定した関数の設定を返す

    @component-integration @PT-MCP-AWS_LAMBDA_GET_FUNCTION_CONFIGURATION-001-001
    Scenario: 関数 order-notifier のバージョン 7 の設定を取得すると、バージョン 7 のメモリの 256 MB を返す
      Given Lambda の関数 order-notifier に、メモリが 512 MB の最新のコードと、メモリが 256 MB のバージョン 7 がある
      When エージェントが、関数 order-notifier のバージョン 7 の設定を取得する
      Then 関数 order-notifier の設定が返る
      Then 設定のバージョンが、7 になる
      Then メモリが、256 MB になる
