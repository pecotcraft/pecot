Feature: 外部インタフェース

  @req-pecot-visual-external-interface-001
  Rule: pecot-visual の MCP サーバは、MCP の 2025-11-25 と 2026-07-28 の両方のバージョンに対応し、標準入出力で接続する。接続を閉じると、プロセスを終了する

    @system @scenario-pecot-visual-external-interface-001
    Scenario: MCP のバージョンが異なるクライアントに、すべてのツールの一覧を返す
        Given MCP のバージョン 2025-11-25 のクライアントと、2026-07-28 のクライアントがある
        When それぞれのクライアントが、MCP サーバに接続し、ツールの一覧を取得する
        Then どちらのクライアントも自分のバージョンで接続できる
        And どちらのクライアントにも pecot-visual のすべてのツールの同じ一覧が返る

    @system @scenario-pecot-visual-external-interface-002
    Scenario: クライアントが接続を閉じると、MCP サーバのプロセスが終了する
        Given クライアントが pecot-visual の MCP サーバに接続している
        When クライアントが、接続を閉じる
        Then MCP サーバのプロセスが正常に終了する

  @req-pecot-visual-external-interface-002
  Rule: ツールは、結果を structuredContent と、同じ内容の JSON のテキストで返す。処理に失敗したときは、エラーの種類、失敗の理由、対処の方法を返す。PostToolUse のフックが実行するツールは、エラーの代わりに、失敗の理由をエージェントに通知する

    @component-integration @scenario-pecot-visual-external-interface-003
    Scenario: ツールが成功すると、structuredContent と同じ内容の JSON のテキストを返す
        Given draw.io の図が保存されている
        When エージェントが、出力先を指定せずに、図を変換する
        Then `structuredContent` と同じ内容の JSON のテキストが返る
        And エラーは返らない

    @component-integration @scenario-pecot-visual-external-interface-004
    Scenario: ツールが失敗すると、エラーの種類、失敗の理由、対処の方法を返す
        Given Slidev のプロジェクトが、テーマを参照していない
        When エージェントが、Slidev のプロジェクトを検査する
        Then テーマを参照していないことを伝えるエラーになる
        And 失敗の理由と対処の方法が返る
        And `structuredContent` と同じ内容の JSON のテキストが返る

    @component-integration @scenario-pecot-visual-external-interface-005
    Scenario: レイアウトの規約の取得に失敗すると、エラーの代わりに、失敗の理由をエージェントに通知する
        Given テーマの設定のファイルに、JSON の構文の誤りがある
        When エージェントが、ページを編集する
        And フックが、ページのレイアウトの規約を取得する
        Then エラーは返らない
        And テーマの設定のファイルの誤りが、理由としてエージェントに通知される
        And `structuredContent` と同じ内容の JSON のテキストが返る

    @component-integration @scenario-pecot-visual-external-interface-006
    Scenario: npm のレジストリに接続できないと、ネットワークとプロキシの設定の確認を案内する
        Given 実行時依存がインストールされていない
        And npm のレジストリに接続できない
        When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
        Then 実行時依存をインストールできないことを伝えるエラーになる
        And ネットワークとプロキシの設定の確認が案内される
        And Slidev のプロジェクトは作成されない

    @component-integration @scenario-pecot-visual-external-interface-007
    Scenario: プロキシの証明書を検証できないと、NODE_EXTRA_CA_CERTS の設定を案内する
        Given draw.io の図が保存されている
        And 利用者の環境に、ブラウザがインストールされていない
        And TLS の通信を復号するプロキシの認証局の証明書が、`NODE_EXTRA_CA_CERTS` に指定されていない
        When エージェントが、出力先を指定せずに、図を書き出す
        Then ブラウザをインストールできないことを伝えるエラーになる
        And `NODE_EXTRA_CA_CERTS` への認証局の証明書の指定が案内される

  @req-pecot-visual-external-interface-003
  Rule: ツールは、入力が定義に反するか、パスが絶対パスでないと、処理を実行せずにエラーを返す。PostToolUse のフックが実行するツールは、相対パスも受け付ける

    @component-integration @scenario-pecot-visual-external-interface-008
    Scenario: 必須の項目を省略すると、入力エラーを返す
        Given エージェントが pecot-visual の MCP サーバに接続している
        When エージェントが、図のファイルを指定せずに、図の変換を要求する
        Then 図のファイルの指定が必要であることを伝えるエラーになる

    @component-integration @scenario-pecot-visual-external-interface-009
    Scenario: 相対パスを指定すると、ファイルを作成せずにエラーを返す
        Given draw.io の図が保存されている
        When エージェントが、図のファイルを相対パスで指定して、図の変換を要求する
        Then 図のファイルのパスが絶対パスではないことを伝えるエラーになる
        And ファイルは作成されない

  @req-pecot-visual-external-interface-004
  Rule: 複数の呼び出しを同時に受信すると、MCP サーバは、呼び出しの順番でツールを実行する

    @component-integration @scenario-pecot-visual-external-interface-010
    Scenario: 2 つのツールを順番に呼び出すと、呼び出しの順番に結果を返す
        Given エージェントが pecot-visual の MCP サーバに接続している
        When エージェントが、完了まで 5 秒を要するツールを呼び出す
        And エージェントが、その完了を待たずに、1 秒未満で完了するツールを呼び出す
        Then 1 件目の結果が、2 件目の結果より先に返る

  @req-pecot-visual-external-interface-005
  Rule: ツールは、進捗の通知を指定した呼び出しが完了するまで、実行の順番を待つ間も、進捗を 10 秒間隔で通知する

    @component-integration @scenario-pecot-visual-external-interface-011
    Scenario: 実行の順番を待つ間も、実行中も、進捗を 10 秒間隔で通知する
        Given 同じ MCP サーバで、完了まで 20 秒以上を要するツールが実行されている
        When エージェントが、進捗の通知を指定して、完了まで 20 秒以上を要する別のツールを呼び出す
        Then 実行の順番を待つ間、待機中であることを伝える通知が 10 秒間隔で届く
        And ツールの実行中も、完了するまで、通知が 10 秒間隔で届く

  @req-pecot-visual-external-interface-006
  Rule: 呼び出しを取り消すと、ツールは処理を停止し、その呼び出しの進捗を通知しない

    @component-integration @scenario-pecot-visual-external-interface-012
    Scenario: 実行の順番を待っている呼び出しを取り消すと、そのツールを実行しない
        Given draw.io の図が保存されている
        And 同じ MCP サーバで、ほかのツールが実行されている
        And エージェントが呼び出した図の変換が、実行の順番を待っている
        When エージェントが、図の変換の呼び出しを取り消す
        And 実行中のツールが完了する
        Then 図の変換のファイルは作成されない

    @component-integration @scenario-pecot-visual-external-interface-013
    Scenario: 実行中の呼び出しを取り消すと、処理を停止し、進捗を通知しない
        Given エージェントが、進捗の通知を指定して、Slidev のプロジェクトの作成を呼び出している
        And Slidev のプロジェクトのテーマの取得が、完了していない
        When エージェントが、Slidev のプロジェクトの作成の呼び出しを取り消す
        Then Slidev のプロジェクトは作成されない
        And 取り消しの後、その呼び出しの進捗の通知は届かない

  @req-pecot-visual-external-interface-007
  Rule: pecot-visual の MCP サーバは、すべてのスキルのファイルを、MCP の Resources と Skills Extension で提供する

    @component-integration @scenario-pecot-visual-external-interface-014
    Scenario: Resources の一覧を取得すると、すべてのスキルの SKILL.md を返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When クライアントが、MCP の Resources の一覧を取得する
        Then すべてのスキルの `SKILL.md` の URI・名前・説明・形式が返る

    @component-integration @scenario-pecot-visual-external-interface-015
    Scenario: Skills Extension でスキルの一覧を取得すると、すべてのスキルと、そのファイルの URI を返す
        Given Skills Extension に対応したクライアントが、pecot-visual の MCP サーバだけを使用している
        When クライアントが、スキルの一覧を取得する
        Then すべてのスキルの URI・名前・説明が返る
        And スキルごとに、そのスキルのすべてのファイルの URI が返る

    @component-integration @scenario-pecot-visual-external-interface-016
    Scenario: スキルのファイルの URI を指定すると、そのファイルの内容を返す
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        When クライアントが、スキルの一覧にあるすべての URI のファイルを読み込む
        Then どの URI の内容も、pecot-visual のスキルの同じファイルと一致する

  @req-pecot-visual-external-interface-008
  Rule: スキルの重複を防ぐため、プラグインを導入した環境では、pecot-visual の MCP サーバはスキルを提供しない

    @system @scenario-pecot-visual-external-interface-017
    Scenario: プラグインを導入した Claude Code では、MCP サーバがスキルを提供しない
        Given 利用者が、Claude Code に pecot-visual のプラグインを導入している
        When Claude Code が、プラグインの設定で起動した MCP サーバに接続する
        Then MCP サーバは、Resources と Skills Extension を提供しない
        And スキルを読み込むツールが、ツールの一覧に含まれない

  @req-pecot-visual-external-interface-009
  Rule: pecot-visual の MCP サーバは、スキルを読み込めないと、起動せずに理由を標準エラー出力に表示する

    @system @scenario-pecot-visual-external-interface-018
    Scenario: スキルのファイルが無いと、起動せずに理由を表示する
        Given インストールされた MCP サーバに、スキルのファイルが無い
        When クライアントが、MCP サーバを起動する
        Then MCP サーバが、起動せずに終了する
        And スキルを読み込めなかった理由が、標準エラー出力に表示される

  @req-pecot-visual-external-interface-010
  Rule: `.pecotv/.gitignore` を作成するフックは、対象のリポジトリを、Claude の作業ディレクトリ、セッションを開始したディレクトリの順序で決定する

    @system-integration @scenario-pecot-visual-external-interface-019
    Scenario: リポジトリのサブディレクトリでセッションを開始し、v-drawio を実行すると、リポジトリのルートに `.pecotv/.gitignore` を作成する
        Given 利用者が、リポジトリのサブディレクトリで Claude Code を起動した
        When 利用者が、v-drawio のスキルを実行する
        Then リポジトリのルートに `.pecotv/.gitignore` が作成される
        And Claude Code を起動したディレクトリに、`.pecotv` のディレクトリは作成されない

    @system @scenario-pecot-visual-external-interface-020
    Scenario: Claude が Git リポジトリの外で v-drawio を実行すると、セッションを開始したリポジトリに `.pecotv/.gitignore` を作成する
        Given 利用者が、リポジトリのサブディレクトリで Claude Code を起動した
        And Claude が、Git リポジトリの外のディレクトリに移動した
        When Claude が、v-drawio のスキルを実行する
        Then リポジトリのルートに `.pecotv/.gitignore` が作成される

  @req-pecot-visual-external-interface-011
  Rule: `.pecotv/.gitignore` を作成するフックは、もし対象のリポジトリを決定できないなら、セッションを開始したディレクトリの直下のすべての Git リポジトリを対象にする

    @system-integration @scenario-pecot-visual-external-interface-021
    Scenario: 直下に 2 つのリポジトリがあるディレクトリで v-drawio を実行すると、両方のリポジトリに `.pecotv/.gitignore` を作成する
        Given 利用者が、直下に 2 つのリポジトリがあるディレクトリで Claude Code を起動した
        And そのディレクトリは、Git リポジトリではない
        When 利用者が、v-drawio のスキルを実行する
        Then 両方のリポジトリに `.pecotv/.gitignore` が作成される
        And Claude Code を起動したディレクトリに、`.pecotv` のディレクトリは作成されない

    @system-integration @scenario-pecot-visual-external-interface-022
    Scenario: 直下にも Git リポジトリが無いディレクトリで v-drawio を実行すると、`.pecotv/.gitignore` を作成しない
        Given 利用者が、直下に Git リポジトリが無いディレクトリで Claude Code を起動した
        And そのディレクトリは、Git リポジトリではない
        When 利用者が、v-drawio のスキルを実行する
        Then Claude Code を起動したディレクトリに、`.pecotv/.gitignore` は作成されない

  @req-pecot-visual-external-interface-012
  Rule: `.pecotv/.gitignore` を作成するフックは、git がこのファイルを追跡している間、内容を変更しない

    @system-integration @scenario-pecot-visual-external-interface-023
    Scenario: 利用者が変更した `.pecotv/.gitignore` を git が追跡していると、内容を変更しない
        Given 利用者が変更した `.pecotv/.gitignore` を、git が追跡している
        When 利用者が、そのリポジトリでセッションを開始する
        Then `.pecotv/.gitignore` の内容は変わらない
        And `.pecotv/.gitignore` の修正は案内されない

  @req-pecot-visual-external-interface-013
  Rule: 図かエビデンスを作成するツールは、`.pecotv/.gitignore` が無い間、`.pecotv` の下にファイルを作成すると、`.pecotv` の下のファイルを git の管理の対象から外す

    @component-integration @scenario-pecot-visual-external-interface-024
    Scenario: 図のドラフトを `.pecotv` の下で HTML と PNG に変換すると、3 つのファイルが `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリに、`.pecotv/.gitignore` が無い
        And Git リポジトリの `.pecotv/work/drawio` に、図のドラフトがある
        When エージェントが、図のドラフトを、同じディレクトリの HTML と PNG に変換する
        Then 図のドラフト・HTML・PNG が、`git status` に表示されない

    @component-integration @scenario-pecot-visual-external-interface-025
    Scenario: 図のドラフトを `.pecotv` の下で SVG と PDF に書き出すと、3 つのファイルが `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリに、`.pecotv/.gitignore` が無い
        And Git リポジトリの `.pecotv/work/drawio` に、図のドラフトがある
        When エージェントが、図のドラフトを、同じディレクトリの SVG と PDF に書き出す
        Then 図のドラフト・SVG・PDF が、`git status` に表示されない

    @component-integration @scenario-pecot-visual-external-interface-026
    Scenario: スクリーンショットを `.pecotv` の下の xlsx にまとめると、仕様 JSON と xlsx が `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリに、`.pecotv/.gitignore` が無い
        And Git リポジトリの `.pecotv/work/evidence` に、エビデンスの仕様 JSON がある
        When エージェントが、スクリーンショットを、同じディレクトリの xlsx にまとめる
        Then 仕様 JSON と xlsx が、`git status` に表示されない

    @component-integration @scenario-pecot-visual-external-interface-027
    Scenario: 図のドラフトをサブディレクトリ `web` の `.pecotv` の下で HTML と PNG に変換すると、3 つのファイルが `git status` に表示されない
        Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
        And Git リポジトリのサブディレクトリ `web` に、`.pecotv/.gitignore` が無い
        And `web` の `.pecotv/work/drawio` に、図のドラフトがある
        When エージェントが、図のドラフトを、同じディレクトリの HTML と PNG に変換する
        Then 図のドラフト・HTML・PNG が、`git status` に表示されない
