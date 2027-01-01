Feature: aws_lambda_list_functions

  Lambda の関数を一覧にするツールです。エージェントが、リージョンにある関数の名前や設定を調べるときに使用します。

  @req-aws_lambda_list_functions-001
  Rule: aws_lambda_list_functions は、リージョンの Lambda の関数の一覧を返す

    @component-integration @scenario-aws_lambda_list_functions-001
    Scenario: リージョン ap-northeast-1 の関数の一覧を取得すると、関数 order-notifier と order-importer を返す
      Given リージョン ap-northeast-1 に、Lambda の関数 order-notifier と order-importer がある
      When エージェントが、リージョン ap-northeast-1 の関数の一覧を取得する
      Then 関数 order-notifier と order-importer が返る
