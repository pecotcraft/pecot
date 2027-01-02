Feature: Find project root

  `projectRoot()`

  プロジェクトのルートのディレクトリを決定する関数です。pecot-workflow のツールが、作業ファイルを保存する場所を決定するときに使用します。

  @WORKFLOW_CORE-LIBRARY-PROJECT_ROOT-001
  Rule: プロジェクトのルートは、CLAUDE_PROJECT_DIR、作業ディレクトリの Git リポジトリのルートの順序で決定する

    @component @WORKFLOW_CORE-LIBRARY-PROJECT_ROOT-001-001
    Scenario: CLAUDE_PROJECT_DIR があると、Git リポジトリのルートより優先する
      Given 作業ディレクトリが、Git リポジトリのルートになっている
      And CLAUDE_PROJECT_DIR が、別のディレクトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then CLAUDE_PROJECT_DIR のディレクトリが返る

    @system-integration @WORKFLOW_CORE-LIBRARY-PROJECT_ROOT-001-002
    Scenario: CLAUDE_PROJECT_DIR が無いと、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのサブディレクトリになっている
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @WORKFLOW_CORE-LIBRARY-PROJECT_ROOT-001-003
    Scenario: git のフックの中で git が別のリポジトリを指していても、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのルートになっている
      And git のフックの環境が、別の Git リポジトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @WORKFLOW_CORE-LIBRARY-PROJECT_ROOT-001-004
    Scenario: どちらからも決定できないと、対処方法を示すエラーになる
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリではない
      When ツールが、プロジェクトのルートを取得する
      Then Git リポジトリの中で実行するか、CLAUDE_PROJECT_DIR を設定するよう案内される
