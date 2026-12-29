Feature: aws_lambda_get_function_configuration

  Lambda の関数の設定を返すツールです。エージェントが、関数のランタイムやタイムアウトの値を調べるときに使用します。

  @req-aws_lambda_get_function_configuration-001
  Rule: aws_lambda_get_function_configuration は、指定した関数の設定を返す

    @component-integration
    Scenario: qualifier にバージョンの番号を指定すると、指定したバージョンの設定を返す
      Given Lambda の関数 `order-notifier` に、メモリが 512 MB の `$LATEST` と、メモリが 256 MB のバージョン `7` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "order-notifier", "qualifier": "7"}}
        """
      Then 結果の structuredContent の `FunctionName` が、指定した関数の名前と一致する
      Then 結果の structuredContent の `Version` が `7` になる
      Then 結果の structuredContent の `MemorySize` が `256` になる
