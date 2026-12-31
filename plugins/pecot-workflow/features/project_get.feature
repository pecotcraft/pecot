Feature: project_get

  作業に使用しているボードと、登録したリポの設定を返すツールです。w-backlog などのスキルが、Epic を作成するリポを調べるときに使用します。

  @req-project_get-001
  Rule: project_get は、使用中の設定ファイルの絶対パスを返す

    @component-integration @scenario-project_get-001
    Scenario: 設定の要約を取得すると、使用中の設定ファイルの絶対パスを返す
      Given 使用中の設定ファイルが、`.pecot/config/projects/example-org-1.json` になっている
      When エージェントが、プロジェクトの設定の要約を取得する
      Then 使用中の設定ファイルの絶対パスが返される
