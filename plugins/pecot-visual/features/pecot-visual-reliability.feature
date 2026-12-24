Feature: 信頼性

  @req-pecot-visual-reliability-001
  Rule: ツールの呼び出しが失敗しても、MCP サーバは終了せず、次の呼び出しに応答する

    @component-integration
    Scenario: ツールがエラーを返した後も、次の呼び出しは成功する
      Given エージェントが `drawio_create` を、存在しない `/work/none.drawio` を指定して呼び出し、エラーの結果を受け取っている
      And `/work/flow.drawio` に図が保存されている
      When エージェントが同じ接続で `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果に `isError` が無く、`url` が返る
