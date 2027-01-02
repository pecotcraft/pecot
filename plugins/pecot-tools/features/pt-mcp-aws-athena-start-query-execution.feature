Feature: aws_athena_start_query_execution

  データを変更しない Athena のクエリを実行するツールです。エージェントが、S3 にあるデータを SQL で調べるときに使用します。クエリの結果は、S3 に保存されます。

  @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-001
  Rule: aws_athena_start_query_execution は、参照専用のクエリを開始し、クエリの ID を返す

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-001-001
    Scenario: データの検索と、テーブルと実行計画を調べるクエリを開始すると、開始したクエリの ID を返す
      Given Athena が、開始したクエリに ID を発行する
      When エージェントが、検索・名前を付けた副問い合わせ・テーブルの一覧・テーブルの定義・実行計画のクエリを、1 つずつ開始する
      Then Athena が、5 つのクエリを開始した順に受け取る
      Then どの操作も成功する
      Then どのクエリも、Athena が発行した ID が返る

  @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-002
  Rule: aws_athena_start_query_execution は、参照専用と確認できないクエリを拒否する

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-002-001
    Scenario: 注文のテーブルを削除・変更するクエリを開始すると、許可されていない操作として拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、注文のテーブルの削除・行の追加・複製・S3 への書き出しのクエリを、1 つずつ開始する
      Then どのクエリも、許可されていない操作を伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-002-002
    Scenario: 注文の行を追加しながら実行計画を調べるクエリを開始すると、許可されていない操作として拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、注文の行を追加しながら実行計画を調べるクエリを開始する
      Then 許可されていない操作を伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-002-003
    Scenario: 引用符かコメントを閉じていないクエリと、空のクエリを開始すると、許可されていない操作として拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、引用符を閉じていないクエリ・コメントを閉じていないクエリ・空のクエリを、1 つずつ開始する
      Then どのクエリも、許可されていない操作を伝えるエラーになる
      Then AWS に要求が送信されない

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-002-004
    Scenario: 括弧か値の列挙で始まるクエリを開始すると、データを変更しないクエリでも、許可されていない操作として拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、括弧で始まる検索のクエリと、値の列挙で始まるクエリを、1 つずつ開始する
      Then どのクエリも、許可されていない操作を伝えるエラーになる
      Then AWS に要求が送信されない

  @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-003
  Rule: aws_athena_start_query_execution は、複数の文の実行を拒否する

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-003-001
    Scenario: 2 つの文をつないだクエリを開始すると、どちらの文も検索でも、許可されていない操作として拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、検索と削除をつないだクエリと、検索を 2 つつないだクエリを、1 つずつ開始する
      Then どのクエリも、許可されていない操作を伝えるエラーになる
      Then どのクエリでも、複数の文を実行できないことが案内される
      Then AWS に要求が送信されない

  @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-004
  Rule: aws_athena_start_query_execution は、catalog だけの指定を拒否する

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-004-001
    Scenario: データベースを指定せずにデータカタログだけを指定してクエリを開始すると、入力の誤りとして拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、データカタログだけを指定して、クエリを開始する
      Then 入力の誤りを伝えるエラーになる
      Then データカタログをデータベースと一緒に指定するよう案内される
      Then AWS に要求が送信されない

  @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-005
  Rule: aws_athena_start_query_execution は、使用できない文字を含む値を拒否する

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-005-001
    Scenario: 使用できない文字を含むデータベース・データカタログ・出力先でクエリを開始すると、入力の誤りとして拒否する
      Given エージェントが、pecot-tools に接続している
      When エージェントが、使用できない文字を含むデータベース・データカタログ・出力先を、1 つずつ指定して、クエリを開始する
      Then どのクエリも、入力の誤りを伝えるエラーになる
      Then どのクエリでも、使用できない文字を含む項目が案内される
      Then AWS に要求が送信されない

    @component-integration @PT-MCP-AWS_ATHENA_START_QUERY_EXECUTION-005-002
    Scenario: 等号と使用できない文字を含む出力先でクエリを開始すると、等号を使用できない文字として案内しない
      Given エージェントが、pecot-tools に接続している
      When エージェントが、等号と使用できない文字を含む出力先を指定して、クエリを開始する
      Then 入力の誤りを伝えるエラーになる
      Then 使用できない文字の案内に、等号が含まれない
      Then AWS に要求が送信されない
