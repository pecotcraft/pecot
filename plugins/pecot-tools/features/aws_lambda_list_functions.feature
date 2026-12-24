Feature: aws_lambda_list_functions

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

    @component-integration
    Scenario: 関数が 0 個のときは、ツールのエラーにせず、空の配列を返す
      Given リージョン `ap-northeast-3` に、Lambda の関数が無い
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_list_functions", "arguments": {"region": "ap-northeast-3"}}
        """
      Then 結果に isError が無い
      Then 結果の structuredContent の `Functions` が空の配列になる
