Feature: 性能

  @req-pecot-visual-performance-001
  Rule: PostToolUse のフックが実行するツールは、同じ MCP サーバで実行中のほかのツールの完了を待たずに、結果を返す

    @component-integration
    Scenario: ほかのツールの実行中に文書を編集すると、file_lint は、ツールの完了を待たずに、違反を返す
      Given 同じ MCP サーバで、ほかのツールが実行中で、まだ完了していない
      When エージェントが、誇張表現のある文書 `/work/docs/note.md` を作成し、フックが次の入力で `file_lint` を実行する
        """
        {"file_path": "/work/docs/note.md", "cwd": "/work"}
        """
      Then 実行中のツールが完了する前に、結果の `additionalContext` に `no-ai-hype-expressions` が記載される

    @component-integration
    Scenario: ほかのツールの実行中に参照の YAML を編集すると、file_validate は、ツールの完了を待たずに、違反を返す
      Given 同じ MCP サーバで、ほかのツールが実行中で、まだ完了していない
      When エージェントが、テーマの `references/plain.yaml` から必須の項目 `category` を削除し、フックが次の入力で `file_validate` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/node_modules/<テーマ>/references/plain.yaml", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 実行中のツールが完了する前に、結果の `additionalContext` に `category` が必須であることが記載される

    @component-integration
    Scenario: ほかのツールの実行中にページを編集すると、file_brief は、そのツールの完了より先に規約を返す
      Given 同じ MCP サーバで、ほかのツールが実行中で、まだ完了していない
      And Slidev のプロジェクトに `layout: plain` のページ `pages/plain.md` がある
      When エージェントが `pages/plain.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "<Slidev のプロジェクト>/pages/plain.md", "cwd": "<Slidev のプロジェクト>"}
        """
      Then 実行中のツールが完了する前に、結果の `additionalContext` に `plain` の規約の節が記載される
