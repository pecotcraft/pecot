Feature: 信頼性

  @req-pecot-visual-reliability-001
  Rule: ツールの呼び出しが失敗しても、MCP サーバは終了せず、次の呼び出しに応答する

    @component-integration @scenario-pecot-visual-reliability-001
    Scenario: ツールがエラーを返した後も、次の呼び出しは成功する
        Given エージェントが、存在しない図の変換を要求し、エラーを受け取っている
        And draw.io の図が保存されている
        When エージェントが、同じ接続で、図を変換する
        Then エラーは返らない
        And 図を表示する draw.io の URL が返る
