Feature: 情報セキュリティ

  @req-workflow-core-information-security-001
  Rule: GitHub の API の要求は、トークンを、GitHub の API のホストだけに送信する

    @component-integration @scenario-workflow-core-information-security-001
    Scenario: GitHub の応答がほかのホストへのリダイレクトだと、リダイレクト先に要求を送信しない
      Given GitHub の応答が、ほかのホストへのリダイレクトになっている
      When ツールが、GitHub からブランチを読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる
      And ほかのホストは、要求を 1 件も受信しない

    @component-integration @scenario-workflow-core-information-security-002
    Scenario: 一覧の次のページがほかのホストにあると、要求を送信しない
      Given GitHub の応答で、一覧の次のページがほかのホストを指している
      When ツールが、GitHub から一覧のすべてのページを読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる
      And ほかのホストは、要求を 1 件も受信しない

    @component @scenario-workflow-core-information-security-003
    Scenario: GitHub の API の接続先の設定がほかのホストだと、要求を送信しない
      Given GitHub の API の接続先の設定が、https://example.com になっている
      When ツールが、GitHub の API の接続先を決定する
      Then 入力の誤りとして失敗する
      And エラーメッセージに、接続先に設定できる URL が含まれる

  @req-workflow-core-information-security-002
  Rule: GitHub の API の要求は、リポジトリとブランチの名前で、要求の対象と異なる API のパスを指定できない

    @component-integration @scenario-workflow-core-information-security-004
    Scenario: リポジトリの名前が `..` だと、要求を送信せずに失敗する
      Given リポジトリの名前が `..` になっている
      When ツールが、GitHub からブランチを読み取る
      Then 失敗の種別が「そのほかの API の失敗」になる
      And GitHub は、要求を 1 件も受信しない

    @component-integration @scenario-workflow-core-information-security-005
    Scenario: ブランチの名前に `?` と `#` があると、名前の文字として送信する
      Given ブランチの名前が `feat/a?b#c` になっている
      When ツールが、GitHub からブランチを読み取る
      Then GitHub は、ブランチ `feat/a?b#c` を読み取る要求を受信する

  @req-workflow-core-information-security-003
  Rule: GitHub の API の失敗のエラーメッセージは、トークンの値を含まない

    @component-integration @scenario-workflow-core-information-security-006
    Scenario: 認証に失敗すると、トークンの値を含まないエラーメッセージを返す
      Given GitHub が、「トークンが正しくない」と応答する
      When ツールが、GitHub からブランチを読み取る
      Then ブランチの読み取りが失敗する
      And エラーメッセージに、トークンの値が含まれない

    @component-integration @scenario-workflow-core-information-security-007
    Scenario: GitHub に接続できないと、トークンの値を含まないエラーメッセージを返す
      Given ツールが、GitHub に接続できない
      When ツールが、GitHub からブランチを読み取る
      Then ブランチの読み取りが失敗する
      And エラーメッセージに、トークンの値が含まれない
