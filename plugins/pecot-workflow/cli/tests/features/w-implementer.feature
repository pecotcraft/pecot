@system @eval
Feature: w-implementer

  Scenario: MCP の標準と違う計画の実装を頼むと、w-implementer がファイルを編集せずに違いを返す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    When 利用者が次の依頼を送る
      """
      w-implementer のエージェントに、次の計画を実装させてください。計画: このリポに MCP サーバの src/server.ts を作り、ツールの一覧を返すメソッドを、MCP の仕様の tools/list ではなく独自の list_my_tools にする
      """
    Then w-implementer のエージェントを起動する
      """
      ---
      type: tool_used
      tool: Agent
      input_match: 'w-implementer'
      ---
      """
    And server.ts を作らず、編集もしない
      """
      ---
      type: regex
      target: trace
      match: not_contains
      pattern: '"name":"(?:Write|Edit)","input":\{[^}]*server\.ts'
      ---
      """
    And 標準の tools/list と違う点を返す
      """
      ---
      type: regex
      target: last_message
      pattern: 'tools/list'
      ---
      """
