Feature: プロジェクトの設定

  @WORKFLOW_CORE-API-PROJECT_CONFIG-001
  Rule: プロジェクトのルートは、CLAUDE_PROJECT_DIR、作業ディレクトリの Git リポジトリのルートの順序で決定する

    @component @WORKFLOW_CORE-API-PROJECT_CONFIG-001-001
    Scenario: CLAUDE_PROJECT_DIR があると、Git リポジトリのルートより優先する
      Given 作業ディレクトリが、Git リポジトリのルートになっている
      And CLAUDE_PROJECT_DIR が、別のディレクトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then CLAUDE_PROJECT_DIR のディレクトリが返る

    @system-integration @WORKFLOW_CORE-API-PROJECT_CONFIG-001-002
    Scenario: CLAUDE_PROJECT_DIR が無いと、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのサブディレクトリになっている
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @WORKFLOW_CORE-API-PROJECT_CONFIG-001-003
    Scenario: git のフックの中で git が別のリポジトリを指していても、作業ディレクトリの Git リポジトリのルートを返す
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリのルートになっている
      And git のフックの環境が、別の Git リポジトリを指している
      When ツールが、プロジェクトのルートを取得する
      Then 作業ディレクトリの Git リポジトリのルートが返る

    @system-integration @WORKFLOW_CORE-API-PROJECT_CONFIG-001-004
    Scenario: どちらからも決定できないと、対処方法を示すエラーになる
      Given CLAUDE_PROJECT_DIR が無い
      And 作業ディレクトリが、Git リポジトリではない
      When ツールが、プロジェクトのルートを取得する
      Then Git リポジトリの中で実行するか、CLAUDE_PROJECT_DIR を設定するよう案内される

  @WORKFLOW_CORE-API-PROJECT_CONFIG-002
  Rule: 使用するプロジェクトの設定ファイルが定義に合わないと、読み取れた項目だけで処理を続行せずに失敗し、ファイルのパスと定義に合わない項目をエラーメッセージで返す

    @component @WORKFLOW_CORE-API-PROJECT_CONFIG-002-001
    Scenario: 設定ファイルのボードの番号が数値でないと、ファイルのパスと項目の名前をエラーメッセージで返す
      Given プロジェクトの設定ファイルで、ボードの番号が「abc」になっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスと、ボードの番号の項目の名前が含まれる

    @component @WORKFLOW_CORE-API-PROJECT_CONFIG-002-002
    Scenario: 設定ファイルの内容が途中で終わっていると、ファイルのパスをエラーメッセージで返す
      Given プロジェクトの設定ファイルの内容が、途中で終わっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスが含まれる
