Feature: API の共通ルール

  @WORKFLOW_CORE-API-COMMON-001
  Rule: workflow-core は、もし git に設定された認証の情報で remote に接続できないなら、端末と askpass での入力を要求せずに失敗する

    @system-integration @WORKFLOW_CORE-API-COMMON-001-001
    Scenario: remote が認証を要求すると、入力を待たずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And git に、認証の情報を取得する方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And git のエラーメッセージに、端末での入力を無効にしている説明が含まれる

    @system-integration @WORKFLOW_CORE-API-COMMON-001-002
    Scenario: 環境変数 `GIT_ASKPASS` に、入力を要求するプログラムがあると、入力を要求せずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And 環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And 認証の情報の入力が、利用者に要求されない

    @system-integration @WORKFLOW_CORE-API-COMMON-001-003
    Scenario: git の設定 `core.askPass` に、入力を要求するプログラムがあると、入力を要求せずに fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And git の設定 `core.askPass` に、認証の情報の入力を要求するプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する
      And 認証の情報の入力が、利用者に要求されない

    @system-integration @WORKFLOW_CORE-API-COMMON-001-004
    Scenario: 環境変数 `GIT_ASKPASS` に、認証の情報を自動で返すプログラムだけがあると、fetch が失敗する
      Given remote が、ユーザー名とパスワードを要求する
      And 環境変数 `GIT_ASKPASS` に、正しいユーザー名とパスワードを自動で返すプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When ツールが、remote から fetch する
      Then 入力を待たずに、fetch が失敗する

  @WORKFLOW_CORE-API-COMMON-002
  Rule: workflow-core は、もし GitHub の API の要求が失敗したなら、認証の失敗・対象が無い・レート制限・そのほかの API の失敗を区別して返す

    @component-integration @WORKFLOW_CORE-API-COMMON-002-001
    Scenario Outline: GitHub が「<GitHub の応答>」と応答すると、「<失敗の種別>」を返す
      Given GitHub が、「<GitHub の応答>」と応答する
      When ツールが、GitHub からブランチを読み取る
      Then 失敗の種別が「<失敗の種別>」になる

      Examples:
        | GitHub の応答                                | 失敗の種別           |
        | トークンが正しくない                         | 認証の失敗           |
        | 対象が見つからない                           | 対象が無い           |
        | 要求が多すぎる                               | レート制限           |
        | API の利用の上限を超えたので、許可しない     | レート制限           |
        | トークンの権限が足りないので、許可しない     | そのほかの API の失敗 |
        | GitHub のサーバでエラーが発生した            | そのほかの API の失敗 |

    @component-integration @WORKFLOW_CORE-API-COMMON-002-002
    Scenario: GitHub のエラーメッセージに 401 の数字が含まれていても、認証の失敗にしない
      Given GitHub が、エラーの種類を示さずに、401 の数字を含むエラーメッセージを返す
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる

    @component-integration @WORKFLOW_CORE-API-COMMON-002-003
    Scenario: 短い時間に Issue を読み取りすぎて GitHub に拒否されると、「レート制限」を返す
      Given GitHub が、「短い時間の要求が多すぎるので、許可しない」と応答する
      When ツールが、GitHub から Issue を読み取る
      Then 失敗の種別が「レート制限」になる
