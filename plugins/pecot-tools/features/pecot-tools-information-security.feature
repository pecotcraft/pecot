Feature: 情報セキュリティ

  @req-pecot-tools-information-security-001
  Rule: pecot-tools は、- で始まる値と、制御文字を含む値を拒否する

    @component-integration @scenario-pecot-tools-information-security-001
    Scenario: `-` で始まる S3 の場所か、`-` で始まるログストリームの名前を指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、`-` で始まる S3 の場所の一覧と、`-` で始まる名前のログストリームのログを、1 つずつ取得する
      Then どの操作も、入力の誤りを伝えるエラーになる
      Then どの操作でも、`-` で始まる値を指定できないことが案内される
      Then AWS に要求が送信されない

    @component-integration @scenario-pecot-tools-information-security-002
    Scenario: 制御文字を含む関数の名前を指定すると、入力の誤りを伝えるエラーになる
      Given エージェントが、pecot-tools に接続している
      When エージェントが、制御文字を含む名前を指定して、関数の設定を取得する
      Then 入力の誤りを伝えるエラーになる
      Then AWS に要求が送信されない

  @req-pecot-tools-information-security-002
  Rule: pecot-tools は、応答の資格情報を置き換える

    @component-integration @scenario-pecot-tools-information-security-003
    Scenario: AWS のエラーに認証情報の値が含まれると、値だけを伏せ字に置き換えて返す
      Given AWS のエラーに、シークレットアクセスキー・セッショントークン・セキュリティトークンの値がある
      Given 同じエラーに、アクセスキー ID がある
      When エージェントが、アカウントを確認する
      Then 3 つの値とアクセスキー ID が、伏せ字になる
      Then 3 つの値の名前は、そのまま返る

    @component-integration @scenario-pecot-tools-information-security-004
    Scenario: バケットの名前にアクセスキー ID が含まれると、一覧のアクセスキー ID を伏せ字に置き換えて返す
      Given S3 に、アクセスキー ID を名前に含むバケットが 2 つある
      When エージェントが、バケットの一覧を取得する
      Then どちらのバケットのアクセスキー ID も、伏せ字になる

  @req-pecot-tools-information-security-003
  Rule: pecot-tools は、既存の AWS の資源を変更しない

    @component-integration @scenario-pecot-tools-information-security-005
    Scenario: AWS の操作をすべて実行すると、AWS の情報の取得と、データを参照するクエリの開始だけを実行する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、AWS のすべての操作を 1 つずつ実行する
      Then AWS で実行された操作が、情報の取得とクエリの開始だけになる
      Then Athena で開始されたクエリが、データを参照するクエリの 1 件だけになる

  @req-pecot-tools-information-security-004
  Rule: pecot-tools は、Lambda の環境変数の値を返さない

    @component-integration @scenario-pecot-tools-information-security-006
    Scenario: 関数 order-notifier の設定を取得すると、環境変数の名前だけを返す
      Given Lambda の関数 order-notifier に、値が example-password の環境変数 DB_PASSWORD と、値が info の環境変数 LOG_LEVEL がある
      Given 同じ関数に、値が空の環境変数 FEATURE_FLAG がある
      When エージェントが、関数 order-notifier の設定を取得する
      Then 環境変数 DB_PASSWORD・LOG_LEVEL・FEATURE_FLAG の値が、伏せ字になる
      Then 結果のどこにも、example-password が含まれない

    @component-integration @scenario-pecot-tools-information-security-007
    Scenario: 関数の一覧を取得すると、どの関数の環境変数も名前だけを返す
      Given Lambda の関数 order-notifier に、値が example-password の環境変数 DB_PASSWORD がある
      Given Lambda の関数 order-importer に、値が example-token の環境変数 API_TOKEN がある
      When エージェントが、関数の一覧を取得する
      Then 2 つの関数の環境変数 DB_PASSWORD と API_TOKEN の値が、伏せ字になる
      Then 結果のどこにも、example-password と example-token が含まれない

    @component-integration @scenario-pecot-tools-information-security-008
    Scenario: 5,000 件の関数の一覧が出力の上限を超えても、環境変数の値を返さない
      Given 値が example-password の環境変数 DB_PASSWORD がある Lambda の関数が 5,000 件ある
      When エージェントが、関数の一覧を取得する
      Then 結果が途中までであることが通知される
      Then 途中までの結果に、環境変数の名前 DB_PASSWORD が含まれる
      Then 結果のどこにも、example-password が含まれない
