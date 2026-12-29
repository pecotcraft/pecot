Feature: aws_lambda_list_functions

  Lambda の関数を一覧にするツールです。エージェントが、リージョンにある関数の名前や設定を調べるときに使用します。

  @req-aws_lambda_list_functions-001
  Rule: aws_lambda_list_functions は、リージョンの Lambda の関数の一覧を返す

    @component-integration
    Scenario: リージョンを指定すると、関数の一覧を返す
      Given リージョン `ap-northeast-1` に、Lambda の関数 `order-notifier` と `order-importer` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_functions", "arguments": {"region": "ap-northeast-1"}}
        """
      Then 結果の structuredContent の `Functions` の FunctionName が、`order-notifier` と `order-importer` になる
