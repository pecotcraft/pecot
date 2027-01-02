Feature: ライブラリの共通ルール

  @WORKFLOW_CORE-LIBRARY-COMMON-001
  Rule: workflow-core は、もし git に設定された認証の情報で remote に接続できないなら、端末と askpass での入力を要求せずに失敗する

    @system-integration @WORKFLOW_CORE-LIBRARY-COMMON-001-001
    Scenario: remote が認証を要求すると、入力を待たずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And git に、認証の情報を取得する方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And git のエラーメッセージに、端末での入力を無効にしている説明が含まれる

    @system-integration @WORKFLOW_CORE-LIBRARY-COMMON-001-002
    Scenario: 環境変数 `GIT_ASKPASS` に、入力を要求するプログラムがあると、入力を要求せずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And 環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And 認証の情報の入力が、利用者に要求されない

    @system-integration @WORKFLOW_CORE-LIBRARY-COMMON-001-003
    Scenario: git の設定 `core.askPass` に、入力を要求するプログラムがあると、入力を要求せずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And git の設定 `core.askPass` に、認証の情報の入力を要求するプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And 認証の情報の入力が、利用者に要求されない

    @system-integration @WORKFLOW_CORE-LIBRARY-COMMON-001-004
    Scenario: 環境変数 `GIT_ASKPASS` に、認証の情報を自動で返すプログラムだけがあると、fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And 環境変数 `GIT_ASKPASS` に、正しいユーザー名とパスワードを自動で返すプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
