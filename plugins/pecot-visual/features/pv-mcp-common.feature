Feature: MCP の共通ルール

  @PV-MCP-COMMON-001
  Rule: pecot-visual の MCP サーバは、MCP の 2025-11-25 と 2026-07-28 の両方のバージョンに対応し、標準入出力で接続する。接続を閉じると、プロセスを終了する

    @system @PV-MCP-COMMON-001-001
    Scenario: MCP のバージョンが異なるクライアントに、すべてのツールの一覧を返す
        Given MCP のバージョン 2025-11-25 のクライアントと、2026-07-28 のクライアントがある
        When それぞれのクライアントが、MCP サーバに接続し、ツールの一覧を取得する
        Then どちらのクライアントも自分のバージョンで接続できる
        And どちらのクライアントにも pecot-visual のすべてのツールの同じ一覧が返る

    @system @PV-MCP-COMMON-001-002
    Scenario: クライアントが接続を閉じると、MCP サーバのプロセスが終了する
        Given クライアントが pecot-visual の MCP サーバに接続している
        When クライアントが、接続を閉じる
        Then MCP サーバのプロセスが正常に終了する

  @PV-MCP-COMMON-002
  Rule: ツールは、結果を structuredContent と、同じ内容の JSON のテキストで返す。処理に失敗したときは、エラーの種類、失敗の理由、対処の方法を返す。PostToolUse のフックが実行するツールは、エラーの代わりに、失敗の理由をエージェントに通知する

    @component-integration @PV-MCP-COMMON-002-001
    Scenario: ツールが成功すると、structuredContent と同じ内容の JSON のテキストを返す
        Given draw.io の図が保存されている
        When エージェントが、出力先を指定せずに、図を変換する
        Then `structuredContent` と同じ内容の JSON のテキストが返る
        And エラーは返らない

    @component-integration @PV-MCP-COMMON-002-002
    Scenario: ツールが失敗すると、エラーの種類、失敗の理由、対処の方法を返す
        Given Slidev のプロジェクトが、テーマを参照していない
        When エージェントが、Slidev のプロジェクトを検査する
        Then テーマを参照していないことを伝えるエラーになる
        And 失敗の理由と対処の方法が返る
        And `structuredContent` と同じ内容の JSON のテキストが返る

    @component-integration @PV-MCP-COMMON-002-003
    Scenario: レイアウトの規約の取得に失敗すると、エラーの代わりに、失敗の理由をエージェントに通知する
        Given テーマの設定のファイルに、JSON の構文の誤りがある
        When エージェントが、ページを編集する
        And フックが、ページのレイアウトの規約を取得する
        Then エラーは返らない
        And テーマの設定のファイルの誤りが、理由としてエージェントに通知される
        And `structuredContent` と同じ内容の JSON のテキストが返る

    @component-integration @PV-MCP-COMMON-002-004
    Scenario: npm のレジストリに接続できないと、ネットワークとプロキシの設定の確認を案内する
        Given 実行時依存がインストールされていない
        And npm のレジストリに接続できない
        When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
        Then 実行時依存をインストールできないことを伝えるエラーになる
        And ネットワークとプロキシの設定の確認が案内される
        And Slidev のプロジェクトは作成されない

    @component-integration @PV-MCP-COMMON-002-005
    Scenario: プロキシの証明書を検証できないと、NODE_EXTRA_CA_CERTS の設定を案内する
        Given draw.io の図が保存されている
        And 利用者の環境に、ブラウザがインストールされていない
        And TLS の通信を復号するプロキシの認証局の証明書が、`NODE_EXTRA_CA_CERTS` に指定されていない
        When エージェントが、出力先を指定せずに、図を書き出す
        Then ブラウザをインストールできないことを伝えるエラーになる
        And `NODE_EXTRA_CA_CERTS` への認証局の証明書の指定が案内される

  @PV-MCP-COMMON-003
  Rule: ツールは、入力が定義に反するか、パスが絶対パスでないと、処理を実行せずにエラーを返す。PostToolUse のフックが実行するツールは、相対パスも受け付ける

    @component-integration @PV-MCP-COMMON-003-001
    Scenario: 必須の項目を省略すると、入力エラーを返す
        Given エージェントが pecot-visual の MCP サーバに接続している
        When エージェントが、図のファイルを指定せずに、図の変換を要求する
        Then 図のファイルの指定が必要であることを伝えるエラーになる

    @component-integration @PV-MCP-COMMON-003-002
    Scenario: 相対パスを指定すると、ファイルを作成せずにエラーを返す
        Given draw.io の図が保存されている
        When エージェントが、図のファイルを相対パスで指定して、図の変換を要求する
        Then 図のファイルのパスが絶対パスではないことを伝えるエラーになる
        And ファイルは作成されない

  @PV-MCP-COMMON-004
  Rule: 複数の呼び出しを同時に受信すると、MCP サーバは、呼び出しの順番でツールを実行する

    @component-integration @PV-MCP-COMMON-004-001
    Scenario: 2 つのツールを順番に呼び出すと、呼び出しの順番に結果を返す
        Given エージェントが pecot-visual の MCP サーバに接続している
        When エージェントが、完了まで 5 秒を要するツールを呼び出す
        And エージェントが、その完了を待たずに、1 秒未満で完了するツールを呼び出す
        Then 1 件目の結果が、2 件目の結果より先に返る

  @PV-MCP-COMMON-005
  Rule: ツールは、進捗の通知を指定した呼び出しが完了するまで、実行の順番を待つ間も、進捗を 10 秒間隔で通知する

    @component-integration @PV-MCP-COMMON-005-001
    Scenario: 実行の順番を待つ間も、実行中も、進捗を 10 秒間隔で通知する
        Given 同じ MCP サーバで、完了まで 20 秒以上を要するツールが実行されている
        When エージェントが、進捗の通知を指定して、完了まで 20 秒以上を要する別のツールを呼び出す
        Then 実行の順番を待つ間、待機中であることを伝える通知が 10 秒間隔で届く
        And ツールの実行中も、完了するまで、通知が 10 秒間隔で届く

  @PV-MCP-COMMON-006
  Rule: 呼び出しを取り消すと、ツールは処理を停止し、その呼び出しの進捗を通知しない

    @component-integration @PV-MCP-COMMON-006-001
    Scenario: 実行の順番を待っている呼び出しを取り消すと、そのツールを実行しない
        Given draw.io の図が保存されている
        And 同じ MCP サーバで、ほかのツールが実行されている
        And エージェントが呼び出した図の変換が、実行の順番を待っている
        When エージェントが、図の変換の呼び出しを取り消す
        And 実行中のツールが完了する
        Then 図の変換のファイルは作成されない

    @component-integration @PV-MCP-COMMON-006-002
    Scenario: 実行中の呼び出しを取り消すと、処理を停止し、進捗を通知しない
        Given エージェントが、進捗の通知を指定して、Slidev のプロジェクトの作成を呼び出している
        And Slidev のプロジェクトのテーマの取得が、完了していない
        When エージェントが、Slidev のプロジェクトの作成の呼び出しを取り消す
        Then Slidev のプロジェクトは作成されない
        And 取り消しの後、その呼び出しの進捗の通知は届かない

  @PV-MCP-COMMON-007
  Rule: pecot-visual のツールは、もし git の認証情報でテーマかその依存を取得できないなら、端末・askpass・Git Credential Manager での入力を要求せずにエラーを返す

    @system-integration @PV-MCP-COMMON-007-001
    Scenario: 環境変数 `GIT_ASKPASS` に、入力を要求するプログラムがあると、入力を要求せずに、認証の失敗のエラーを返す
      Given テーマのリポジトリが、ユーザー名とパスワードを要求する
      And 環境変数 `GIT_ASKPASS` に、認証の情報の入力を要求するプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then 認証の情報の入力が、利用者に要求されない
      And テーマのリポジトリの認証に失敗したことを伝えるエラーになる

    @component-integration @PV-MCP-COMMON-007-002
    Scenario: SSH の鍵のパスフレーズが必要だと、入力を要求せずに、認証の失敗のエラーを返す
      Given テーマのリポジトリ用の SSH の鍵に、パスフレーズが設定されている
      And 環境変数 `SSH_ASKPASS` に、パスフレーズの入力を要求するプログラムが設定されている
      And SSH に、パスフレーズを取得するほかの方法が設定されていない
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then パスフレーズの入力が、利用者に要求されない
      And テーマのリポジトリの認証に失敗したことを伝えるエラーになる

    @component-integration @PV-MCP-COMMON-007-003
    Scenario: Git Credential Manager にテーマのリポジトリの認証の情報が保存されていないと、認証の画面を表示せずに、認証の失敗のエラーを返す
      Given テーマのリポジトリが、ユーザー名とパスワードを要求する
      And git に、認証の情報を取得する方法として Git Credential Manager が設定されている
      And Git Credential Manager に、テーマのリポジトリの認証の情報が保存されていない
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then Git Credential Manager の認証の画面が表示されない
      And テーマのリポジトリの認証に失敗したことを伝えるエラーになる

    @component-integration @PV-MCP-COMMON-007-004
    Scenario: Git Credential Manager にテーマの依存のリポジトリの認証の情報が保存されていないと、認証の画面を表示せずに、依存をインストールできないことを伝えるエラーを返す
      Given タグ v1.0.0 のテーマに、ユーザー名とパスワードを要求する git のリポジトリへの依存がある
      And git に、認証の情報を取得する方法として Git Credential Manager が設定されている
      And Git Credential Manager に、依存のリポジトリの認証の情報が保存されていない
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then Git Credential Manager の認証の画面が表示されない
      And テーマの依存をインストールできないことを伝えるエラーになる
      And 依存のリポジトリの認証に失敗したことが、理由として返る
      And git の認証情報の設定が案内される

    @system-integration @PV-MCP-COMMON-007-005
    Scenario: 環境変数 `GIT_ASKPASS` に、テーマの依存のリポジトリの認証の情報を自動で返すプログラムだけがあると、依存をインストールできないことを伝えるエラーを返す
      Given タグ v1.0.0 のテーマに、ユーザー名とパスワードを要求する git のリポジトリへの依存がある
      And 環境変数 `GIT_ASKPASS` に、正しいユーザー名とパスワードを自動で返すプログラムが設定されている
      And git に、認証の情報を取得するほかの方法が設定されていない
      When エージェントが、タグ v1.0.0 のテーマで Slidev のプロジェクトを作成する
      Then テーマの依存をインストールできないことを伝えるエラーになる
      And git の認証情報の設定が案内される
