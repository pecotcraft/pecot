Feature: Load project config

  `loadConfig()`

  プロジェクトの設定ファイルを読み取る関数です。pecot-workflow のツールが、設定を使用する前に使用します。

  @WORKFLOW_CORE-LIBRARY-LOAD_CONFIG-001
  Rule: 使用するプロジェクトの設定ファイルが定義に合わないと、読み取れた項目だけで処理を続行せずに失敗し、ファイルのパスと定義に合わない項目をエラーメッセージで返す

    @component @WORKFLOW_CORE-LIBRARY-LOAD_CONFIG-001-001
    Scenario: 設定ファイルのボードの番号が数値でないと、ファイルのパスと項目の名前をエラーメッセージで返す
      Given プロジェクトの設定ファイルで、ボードの番号が「abc」になっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスと、ボードの番号の項目の名前が含まれる

    @component @WORKFLOW_CORE-LIBRARY-LOAD_CONFIG-001-002
    Scenario: 設定ファイルの内容が途中で終わっていると、ファイルのパスをエラーメッセージで返す
      Given プロジェクトの設定ファイルの内容が、途中で終わっている
      When ツールが、プロジェクトの設定ファイルを読み取る
      Then 設定ファイルの誤りとして失敗する
      And エラーメッセージに、設定ファイルのパスが含まれる
