Feature: 性能

  @req-pecot-visual-performance-001
  Rule: PostToolUse のフックが実行するツールは、同じ MCP サーバで実行中のほかのツールの完了を待たずに、結果を返す

    @component-integration
    Scenario: ほかのツールの実行中にページを編集すると、file_brief は、そのツールの完了より先に規約を返す
      Given 同じ MCP サーバで、ほかのツールが実行中で、まだ完了していない
      And talk-dir に `layout: plain` のページ `pages/plain.md` がある
      When エージェントが `pages/plain.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<talk-dir>/pages/plain.md", "cwd": "<talk-dir>"}
        """
      Then 実行中のツールが完了する前に、結果の `additionalContext` に `plain` の規約の節が記載される
