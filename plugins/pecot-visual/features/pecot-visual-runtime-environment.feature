Feature: 情報システム稼働環境

  @req-pecot-visual-runtime-environment-001
  Rule: ツールは、Windows 形式のパスを、対応する WSL のパスに変換して処理し、変換できないパスにはエラーを返す

    @system
    Scenario: Windows 形式のパスを指定すると、対応する WSL のパスのファイルを読み書きする
      Given Windows の MCP クライアントが、WSL のディストリビューション `Ubuntu` の MCP サーバに接続している
      And WSL の `/home/me/spec.json` に、`evidence_create` の仕様 JSON が保存され、仕様 JSON に記載した画像も保存されている
      And Windows に、ディレクトリ `C:\work` がある
      When エージェントが `evidence_create` を次の入力で呼び出す
        """
        {"input_path": "\\\\wsl.localhost\\Ubuntu\\home\\me\\spec.json", "out_path": "C:\\work\\evidence.xlsx"}
        """
      Then WSL の `/mnt/c/work/evidence.xlsx` が作成される

    @system
    Scenario: MCP サーバを実行していないディストリビューションのパスを指定すると、invalid-path のエラーを返す
      Given Windows の MCP クライアントが、WSL のディストリビューション `Ubuntu` の MCP サーバに接続している
      When エージェントが `evidence_create` を次の入力で呼び出す
        """
        {"input_path": "\\\\wsl.localhost\\Debian\\home\\me\\spec.json", "out_path": "C:\\work\\evidence.xlsx"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-path` になる
      And WSL の `/mnt/c/work/evidence.xlsx` は作成されない

  @req-pecot-visual-runtime-environment-002
  Rule: ツールは、もし必要な実行時依存かブラウザがインストールされていないなら、別のツールの呼び出しを必要とせずに、インストールしてから処理を実行する

    @system
    Scenario: ツールの一覧に、runtime_setup が含まれない
      Given クライアントが pecot-visual の MCP サーバに接続している
      When クライアントが `tools/list` を呼び出す
        """
        {"method": "tools/list"}
        """
      Then ツールの一覧に `runtime_setup` が含まれない

    @component-integration
    Scenario: 実行時依存とブラウザがインストールされていない環境で slide_convert を呼び出すと、1 回の呼び出しで PPTX を作成する
      Given Slidev のプロジェクト `/work/talk` があり、実行時依存とブラウザがインストールされていない
      When エージェントが、`progressToken` を指定して、`slide_convert` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "out_path": "/work/talk.pptx"}
        """
      Then インストールしているソフトウェアの名前を記載した進捗の通知が届く
      And 結果はエラーにならず、`/work/talk.pptx` が作成される

    @component-integration
    Scenario: 実行時依存がインストールされていない環境で slide_create を呼び出すと、1 回の呼び出しで Slidev のプロジェクトを作成する
      Given 実行時依存がインストールされていない
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果はエラーにならず、`/work/talk` が作成される

    @component-integration
    Scenario: ブラウザがインストールされていない環境で drawio_export を呼び出すと、1 回の呼び出しで SVG と PDF を作成する
      Given `/work/flow.drawio` に図が保存されていて、ブラウザがインストールされていない
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果はエラーにならず、`/work/flow.drawio.svg` と `/work/flow.drawio.pdf` が作成される

    @system
    Scenario: 実行時依存がインストールされていないと、slide_create が npm でインストールしてから Slidev のプロジェクトを作成する
      Given 利用者の環境に、実行時依存がインストールされていない
      And `/work/theme` に、見本のあるテーマがある
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "file:/work/theme"}
        """
      Then 実行時依存がプラグインのデータのディレクトリにインストールされる
      And 結果はエラーにならない
      And `/work/talk` が作成される

    @system
    Scenario: ブラウザがインストールされていないと、drawio_create が Chromium をダウンロードしてから PNG を作成する
      Given 利用者の環境に、Chrome・Edge・Playwright の Chromium がインストールされていない
      And `/work/flow.drawio` に図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then Playwright の Chromium がダウンロードされる
      And 結果の `pngFailed` が `false` になる
      And `/work/flow.drawio.png` が作成される

    @system-integration
    Scenario: 実行時依存がインストールされていないと、slide_sync が npm のレジストリからインストールする
      Given 利用者の環境に、実行時依存がインストールされていない
      And Slidev のプロジェクト `/work/talk` はローカルのテーマを参照している
      When エージェントが `slide_sync` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 実行時依存の `@slidev/cli` が `npm install` でインストールされる
      And 結果はエラーにならない
      And 結果の `theme` に、テーマの名前が記載される

    @system-integration
    Scenario: ブラウザがインストールされていないと、drawio_export が Playwright の配布元から Chromium をダウンロードする
      Given 利用者の環境に、Chrome・Edge・Playwright の Chromium がインストールされていない
      And `/work/flow.drawio` に図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then Playwright の Chromium がダウンロードされる
      And `/work/flow.drawio.svg` に、図のラベルの文字が描画される

  @req-pecot-visual-runtime-environment-003
  Rule: ツールは、利用者の環境に Chrome か Edge があると、ブラウザをダウンロードせずに、Chrome か Edge で描画する

    @component-integration
    Scenario: Edge だけがインストールされていると、Edge で PNG を作成する
      Given `/work/flow.drawio` に図が保存されている
      And Edge がインストールされていて、Chrome と Playwright の Chromium はインストールされていない
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then `/work/flow.drawio.html` と `/work/flow.drawio.png` が作成される
      And Playwright の Chromium はダウンロードされない

    @component-integration
    Scenario: Chrome が組織のポリシーで起動できないと、Chromium をダウンロードして PNG を作成する
      Given `/work/flow.drawio` に図が保存されている
      And Chrome がインストールされているが、組織のポリシーのために、ツールから起動できない
      And Edge と Playwright の Chromium はインストールされていない
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then Playwright の Chromium がダウンロードされ、`/work/flow.drawio.png` が作成される

  @req-pecot-visual-runtime-environment-004
  Rule: ツールは、ブラウザの起動に必要な OS のライブラリが不足していると、OS のライブラリをインストールせずに、利用者が実行するコマンドをエラーで案内する

    @component-integration
    Scenario: パスワード無しで sudo を使用できる環境でも、sudo を実行せずに、コマンドを案内する
      Given 利用者は、apt でパッケージを管理する Linux を使用し、パスワード無しで `sudo` を使用できる
      And `/work/flow.drawio` に図が保存されている
      And Chrome と Edge がインストールされておらず、Chromium の起動に必要な OS のライブラリ `libatk-1.0.so.0` もインストールされていない
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `isError` が `true`、`kind` が `chromium-host-deps-missing` になる
      And 結果の `detail` に、`libatk-1.0.so.0` と、`apt-get install` を含むコマンドが記載される
      And OS に新しいパッケージはインストールされない

  @req-pecot-visual-runtime-environment-005
  Rule: pecot-visual の MCP サーバは、Node.js が脆弱性を修正した最小バージョンより古いと、起動せずに、必要なバージョンを標準エラー出力に表示する

    @component-integration
    Scenario: 最小バージョンより古い 24 系の Node.js で起動すると、起動せずに、必要なバージョンを表示する
      Given 利用者の環境の Node.js が、24 系の最小バージョンの 1 つ前のバージョンになっている
      When Claude Code が、次のコマンドで pecot-visual の MCP サーバを起動する
        """
        npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>
        """
      Then MCP サーバが終了コード 1 で終了する
      And 標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される

    @component-integration
    Scenario: 最小バージョンより古い 26 系の Node.js で起動すると、起動せずに、必要なバージョンを表示する
      Given 利用者の環境の Node.js が、26 系の最小バージョンの 1 つ前のバージョンになっている
      When Claude Code が、次のコマンドで pecot-visual の MCP サーバを起動する
        """
        npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>
        """
      Then MCP サーバが終了コード 1 で終了する
      And 標準エラー出力に、メジャーバージョンごとの最小バージョンが表示される

  @req-pecot-visual-runtime-environment-006
  Rule: pecot-visual は、セッションの開始時に、Node.js が脆弱性を修正した最小バージョンより古いと、必要なバージョンを案内する

    @component-integration
    Scenario: 最小バージョンより古い 24 系の Node.js でセッションを開始すると、必要なバージョンが案内される
      Given 利用者の環境の Node.js が、24 系の最小バージョンの 1 つ前のバージョンになっている
      When Claude Code がセッションの開始で pecot-visual の SessionStart のフックを起動する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<プロジェクト>"}
        """
      Then 画面に、`does not include fixes for known vulnerabilities; not starting` が表示される
      And 画面に、メジャーバージョンごとの最小バージョンが表示される
