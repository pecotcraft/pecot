Feature: 性能

  @req-pecot-visual-performance-001
  Rule: PostToolUse のフックが実行するツールは、同じ MCP サーバで実行中のほかのツールの完了を待たずに、結果を返す

    @component-integration @scenario-pecot-visual-performance-001
    Scenario: ほかのツールの実行中に文書を編集すると、実行中のツールの完了を待たずに、文書の違反を返す
        Given 同じ MCP サーバで実行中のほかのツールが、まだ完了していない
        When エージェントが、誇張表現のある文書を作成する
        And フックが、文書を検査する
        Then 実行中のツールが完了する前に、誇張表現の違反がエージェントに通知される

    @component-integration @scenario-pecot-visual-performance-002
    Scenario: ほかのツールの実行中にレイアウトの仕様の YAML を編集すると、実行中のツールの完了を待たずに、YAML の違反を返す
        Given 同じ MCP サーバで実行中のほかのツールが、まだ完了していない
        When エージェントが、テーマのレイアウトの仕様の YAML から、必須の項目を削除する
        And フックが、レイアウトの仕様の YAML を検証する
        Then 実行中のツールが完了する前に、必須の項目の不足がエージェントに通知される

    @component-integration @scenario-pecot-visual-performance-003
    Scenario: ほかのツールの実行中にページを編集すると、実行中のツールの完了を待たずに、レイアウトの規約を返す
        Given 同じ MCP サーバで実行中のほかのツールが、まだ完了していない
        And Slidev のプロジェクトに、テーマのレイアウトのページがある
        When エージェントが、そのページを編集する
        And フックが、ページのレイアウトの規約を取得する
        Then 実行中のツールが完了する前に、ページのレイアウトの規約がエージェントに通知される
