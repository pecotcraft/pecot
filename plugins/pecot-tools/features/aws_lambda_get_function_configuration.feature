Feature: aws_lambda_get_function_configuration

  @req-aws_lambda_get_function_configuration-001
  Rule: aws_lambda_get_function_configuration は、指定した関数の設定を返す

    @component-integration
    Scenario: 関数の名前だけを指定すると、$LATEST の設定を返す
      Given Lambda の関数 `order-notifier` に、メモリが 512 MB の `$LATEST` と、メモリが 256 MB のバージョン `7` がある
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "order-notifier"}}
        """
      Then 結果の structuredContent の `FunctionName` が、指定した関数の名前と一致する
      Then 結果の structuredContent の `Version` が `$LATEST` になる
      Then 結果の structuredContent の `MemorySize` が `512` になる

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

    @component-integration
    Scenario: qualifier にエイリアスの名前を指定すると、バージョン 7 の設定を返す
      Given Lambda の関数 `order-notifier` に、メモリが 512 MB の `$LATEST` と、メモリが 256 MB のバージョン `7` がある
      Given Lambda の関数 `order-notifier` のエイリアス `live` が、バージョン `7` を指している
      When 利用者のエージェントが、MCP のクライアントから、次の入力でツールを 1 行ずつ呼び出す
        """
        {"name": "aws_lambda_get_function_configuration", "arguments": {"function_name": "order-notifier", "qualifier": "live"}}
        """
      Then 結果の structuredContent の `FunctionName` が、指定した関数の名前と一致する
      Then 結果の structuredContent の `Version` が `7` になる
      Then 結果の structuredContent の `MemorySize` が `256` になる
