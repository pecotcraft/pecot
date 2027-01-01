Feature: 情報システム稼働環境

  @req-pecot-visual-runtime-environment-001
  Rule: ツールは、Windows 形式のパスを、対応する WSL のパスに変換して処理し、変換できないパスにはエラーを返す

    @system @scenario-pecot-visual-runtime-environment-001
    Scenario: Windows 形式のパスを指定すると、対応する WSL のパスのファイルを読み書きする
        Given Windows の MCP クライアントが、WSL のディストリビューション `Ubuntu` の MCP サーバに接続している
        And WSL のホームディレクトリに、エビデンスの仕様 JSON と画像が保存されている
        And Windows の C ドライブに、出力先のディレクトリがある
        When エージェントが、`Ubuntu` の仕様 JSON を Windows 形式のパスで指定して、エビデンスを C ドライブに作成する
        Then C ドライブに対応する WSL のディレクトリに、xlsx が作成される

    @system @scenario-pecot-visual-runtime-environment-002
    Scenario: MCP サーバを実行していないディストリビューションのパスを指定すると、エラーを返す
        Given Windows の MCP クライアントが、WSL のディストリビューション `Ubuntu` の MCP サーバに接続している
        When エージェントが、`Debian` の仕様 JSON を Windows 形式のパスで指定して、エビデンスを C ドライブに作成する
        Then パスを変換できないことを伝えるエラーになる
        And C ドライブに対応する WSL のディレクトリに、xlsx は作成されない

  @req-pecot-visual-runtime-environment-002
  Rule: ツールは、もし必要な実行時依存かブラウザがインストールされていないなら、別のツールの呼び出しを必要とせずに、インストールしてから処理を実行する

    @system @scenario-pecot-visual-runtime-environment-003
    Scenario: ツールの一覧に、必要なソフトウェアをインストールするためのツールが含まれない
        Given クライアントが pecot-visual の MCP サーバに接続している
        When クライアントが、ツールの一覧を取得する
        Then 必要なソフトウェアをインストールするためのツールが、ツールの一覧に含まれない

    @component-integration @scenario-pecot-visual-runtime-environment-004
    Scenario: 実行時依存とブラウザがインストールされていない環境でスライドを変換すると、1 回の呼び出しで PPTX を作成する
        Given 実行時依存とブラウザがインストールされていない環境に、Slidev のプロジェクトがある
        When エージェントが、進捗の通知を指定して、スライドを PPTX に変換する
        Then インストールしているソフトウェアの名前が、進捗の通知で届く
        And PPTX が作成される

    @component-integration @scenario-pecot-visual-runtime-environment-005
    Scenario: 実行時依存がインストールされていない環境で Slidev のプロジェクトの作成を要求すると、1 回の呼び出しで作成する
        Given 実行時依存がインストールされていない
        When エージェントが、テーマを指定して Slidev のプロジェクトを作成する
        Then Slidev のプロジェクトが作成される

    @component-integration @scenario-pecot-visual-runtime-environment-006
    Scenario: ブラウザがインストールされていない環境で図を書き出すと、1 回の呼び出しで SVG と PDF を作成する
        Given draw.io の図が保存されている
        And 利用者の環境に、ブラウザがインストールされていない
        When エージェントが、出力先を指定せずに、図を書き出す
        Then 図と同じディレクトリに、SVG が作成される
        And 図と同じディレクトリに、PDF が作成される

    @system @scenario-pecot-visual-runtime-environment-007
    Scenario: 実行時依存がインストールされていないと、npm でインストールしてから Slidev のプロジェクトを作成する
        Given 利用者の環境に、実行時依存がインストールされていない
        And 作業ディレクトリに、見本のあるテーマがある
        When エージェントが、作業ディレクトリのテーマを指定して、Slidev のプロジェクトを作成する
        Then 実行時依存がプラグインのデータのディレクトリにインストールされる
        And Slidev のプロジェクトが作成される

    @system @scenario-pecot-visual-runtime-environment-008
    Scenario: ブラウザがインストールされていないと、Chromium をダウンロードしてから PNG を作成する
        Given 利用者の環境に、Chrome・Edge・Playwright の Chromium がインストールされていない
        And draw.io の図が保存されている
        When エージェントが、図を HTML と PNG に変換する
        Then Playwright の Chromium がダウンロードされる
        And PNG が作成される

    @system-integration @scenario-pecot-visual-runtime-environment-009
    Scenario: 実行時依存がインストールされていないと、npm のレジストリからインストールする
        Given 利用者の環境に、実行時依存がインストールされていない
        And Slidev のプロジェクトが、ローカルのテーマを参照している
        When エージェントが、Slidev のプロジェクトを同期する
        Then 実行時依存が npm のレジストリからインストールされる
        And エラーは返らない
        And 同期したテーマの名前が返る

    @system-integration @scenario-pecot-visual-runtime-environment-010
    Scenario: ブラウザがインストールされていないと、Playwright の配布元から Chromium をダウンロードする
        Given 利用者の環境に、Chrome・Edge・Playwright の Chromium がインストールされていない
        And draw.io の図が保存されている
        When エージェントが、出力先を指定せずに、図を書き出す
        Then Playwright の Chromium がダウンロードされる
        And 作成された SVG に、図のラベルの文字が描画される

  @req-pecot-visual-runtime-environment-003
  Rule: ツールは、利用者の環境に Chrome か Edge があると、ブラウザをダウンロードせずに、Chrome か Edge で描画する

    @component-integration @scenario-pecot-visual-runtime-environment-011
    Scenario: Edge だけがインストールされていると、Edge で PNG を作成する
        Given draw.io の図が保存されている
        And Edge がインストールされている
        And Chrome と Playwright の Chromium はインストールされていない
        When エージェントが、図を HTML と PNG に変換する
        Then 図を表示する HTML が作成される
        And PNG が作成される
        And Playwright の Chromium はダウンロードされない

    @component-integration @scenario-pecot-visual-runtime-environment-012
    Scenario: Chrome が組織のポリシーで起動できないと、Chromium をダウンロードして PNG を作成する
        Given draw.io の図が保存されている
        And インストールされている Chrome を、組織のポリシーのために、ツールから起動できない
        And Edge と Playwright の Chromium はインストールされていない
        When エージェントが、図を HTML と PNG に変換する
        Then Playwright の Chromium がダウンロードされる
        And PNG が作成される

  @req-pecot-visual-runtime-environment-004
  Rule: ツールは、ブラウザの起動に必要な OS のライブラリが不足していると、OS のライブラリをインストールせずに、利用者が実行するコマンドをエラーで案内する

    @component-integration @scenario-pecot-visual-runtime-environment-013
    Scenario: パスワード無しで sudo を使用できる環境でも、sudo を実行せずに、コマンドを案内する
        Given 利用者は、apt でパッケージを管理する Linux を使用している
        And 利用者は、パスワード無しで `sudo` を使用できる
        And draw.io の図が保存されている
        And Chrome と Edge がインストールされていない
        And Chromium の起動に必要な OS のライブラリが不足している
        When エージェントが、出力先を指定せずに、図を書き出す
        Then OS のライブラリが不足していることを伝えるエラーになる
        And 不足しているライブラリの名前が案内される
        And 不足しているパッケージをインストールするコマンドが案内される
        And OS に新しいパッケージはインストールされない

  @req-pecot-visual-runtime-environment-005
  Rule: pecot-visual の MCP サーバは、Node.js が脆弱性を修正した最小バージョンより古いと、起動せずに、必要なバージョンを標準エラー出力に表示する

    @component-integration @scenario-pecot-visual-runtime-environment-014
    Scenario: 最小バージョンより古い 24 系の Node.js で起動すると、起動せずに、必要なバージョンを表示する
        Given 利用者の環境の Node.js が、24 系の最小バージョンの 1 つ前のバージョンになっている
        When Claude Code が、MCP サーバを起動する
        Then MCP サーバが、起動せずに終了する
        And 標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される

    @component-integration @scenario-pecot-visual-runtime-environment-015
    Scenario: 最小バージョンより古い 26 系の Node.js で起動すると、起動せずに、必要なバージョンを表示する
        Given 利用者の環境の Node.js が、26 系の最小バージョンの 1 つ前のバージョンになっている
        When Claude Code が、MCP サーバを起動する
        Then MCP サーバが、起動せずに終了する
        And 標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される

  @req-pecot-visual-runtime-environment-006
  Rule: pecot-visual は、セッションの開始時に、Node.js が脆弱性を修正した最小バージョンより古いと、必要なバージョンを案内する

    @component-integration @scenario-pecot-visual-runtime-environment-016
    Scenario: 最小バージョンより古い 24 系の Node.js でセッションを開始すると、必要なバージョンが案内される
        Given 利用者の環境の Node.js が、24 系の最小バージョンの 1 つ前のバージョンになっている
        When 利用者が、Claude Code のセッションを開始する
        Then 古い Node.js では MCP サーバを起動しないことが、画面に表示される
        And 画面に、メジャーバージョンごとの最小バージョンが表示される
