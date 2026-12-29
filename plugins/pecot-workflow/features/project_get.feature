Feature: project_get

  作業に使用しているボードと、登録したリポの設定を返すツールです。w-backlog などのスキルが、Epic を作成するリポを調べるときに使用します。

  @req-project_get-001
  Rule: project_get は、使用中の設定ファイルの絶対パスを返す

    @component-integration
    Scenario: key を省略すると、設定の要約と一緒に設定ファイルのパスを返す
      Given 使用中の設定ファイルが `.pecot/config/projects/example-org-1.json` になっている
      When エージェントが `project_get` を、`key` を省略した次の入力で呼び出す
        """
        {"name": "project_get", "arguments": {}}
        """
      Then 結果の configPath がその設定ファイルの絶対パスになる
