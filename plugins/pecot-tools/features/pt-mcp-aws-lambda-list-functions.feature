Feature: aws_lambda_list_functions

  Lambda の関数を一覧にするツールです。エージェントが、リージョンにある関数の名前や設定を調べるときに使用します。

  @PT-MCP-AWS_LAMBDA_LIST_FUNCTIONS-001
  Rule: aws_lambda_list_functions は、リージョンの Lambda の関数の一覧を返す

    @component-integration @PT-MCP-AWS_LAMBDA_LIST_FUNCTIONS-001-001
    Scenario: リージョン ap-northeast-1 の関数の一覧を取得すると、関数 order-notifier と order-importer を返す
      Given リージョン ap-northeast-1 に、Lambda の関数 order-notifier と order-importer がある
      When エージェントが、リージョン ap-northeast-1 の関数の一覧を取得する
      Then 関数 order-notifier と order-importer が返る
