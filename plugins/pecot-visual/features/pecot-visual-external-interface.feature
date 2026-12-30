Feature: 外部インタフェース

  @req-pecot-visual-external-interface-001
  Rule: pecot-visual の MCP サーバは、MCP の 2025-11-25 と 2026-07-28 の両方のバージョンに対応し、標準入出力で接続する。接続を閉じると、プロセスを終了する

    @system
    Scenario: MCP のバージョンが異なるクライアントに、すべてのツールの一覧を返す
      Given MCP のバージョン 2025-11-25 のクライアントと、2026-07-28 のクライアントがある
      When それぞれのクライアントが pecot-visual の MCP サーバに接続し、`tools/list` を呼び出す
        """
        {"method": "tools/list"}
        """
      Then どちらのクライアントも自分のバージョンで接続できる
      And どちらのクライアントにも pecot-visual のすべてのツールの同じ一覧が返る

    @system
    Scenario: クライアントが接続を閉じると、MCP サーバのプロセスが終了する
      Given クライアントが pecot-visual の MCP サーバに接続している
      When クライアントが接続を閉じる
        """
        標準入力を閉じる
        """
      Then MCP サーバのプロセスが終了コード 0 で終了する

  @req-pecot-visual-external-interface-002
  Rule: ツールは、結果を structuredContent と、同じ内容の JSON のテキストで返す。処理に失敗したときは、エラーの種類、失敗の理由、対処の方法を返す。PostToolUse のフックが実行するツールは、エラーの代わりに、失敗の理由をエージェントに通知する

    @component-integration
    Scenario: ツールが成功すると、structuredContent と同じ内容の JSON のテキストを返す
      Given `/work/flow.drawio` に図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `content` に、`structuredContent` と同じ内容の JSON のテキストがある
      And 結果に `isError` が無い

    @component-integration
    Scenario: ツールが失敗すると、エラーの種類を kind、失敗の理由と対処の方法を detail で返す
      Given テーマを参照していない Slidev のプロジェクト `/work/talk` がある
      When エージェントが `slide_lint` を次の入力で呼び出す
        """
        {"dir": "/work/talk"}
        """
      Then 結果の `isError` が `true`、`kind` が `theme-none` になる
      And 結果の `detail` に、失敗の理由と対処の方法が記載される
      And 結果の `content` に、`structuredContent` と同じ内容の JSON のテキストがある

    @component-integration
    Scenario: file_brief が失敗すると、エラーの代わりに、失敗の理由を additionalContext で返す
      Given Slidev のプロジェクト `/work/talk` のテーマの `pecot-theme.json` に、JSON の構文の誤りがある
      When エージェントがページ `pages/cover.md` を編集し、フックが次の入力で `file_brief` を実行する
        """
        {"file_path": "/work/talk/pages/cover.md", "cwd": "/work/talk"}
        """
      Then 結果に `isError` が無い
      And 結果の `additionalContext` に、`pecot-theme.json` の誤りが記載される
      And 結果の `content` に、`structuredContent` と同じ内容の JSON のテキストがある

    @component-integration
    Scenario: npm のレジストリに接続できないと、ネットワークとプロキシの設定の確認を案内する
      Given 実行時依存がインストールされておらず、npm のレジストリに接続できない
      When エージェントが `slide_create` を次の入力で呼び出す
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      Then 結果の `isError` が `true`、`kind` が `runtime-install-failed` になる
      And 結果の `detail` に、`npm install` の失敗と、ネットワークとプロキシの設定の確認が記載される
      And `/work/talk` は作成されない

    @component-integration
    Scenario: プロキシの証明書を検証できないと、NODE_EXTRA_CA_CERTS の設定を案内する
      Given `/work/flow.drawio` に図が保存されていて、ブラウザがインストールされていない
      And プロキシが TLS の通信を復号し、プロキシの認証局の証明書は `NODE_EXTRA_CA_CERTS` に指定されていない
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `isError` が `true`、`kind` が `chromium-install-failed` になる
      And 結果の `detail` に、`NODE_EXTRA_CA_CERTS` に認証局の証明書を指定する案内が記載される

  @req-pecot-visual-external-interface-003
  Rule: ツールは、入力が定義に反するか、パスが絶対パスでないと、処理を実行せずにエラーを返す。PostToolUse のフックが実行するツールは、相対パスも受け付ける

    @component-integration
    Scenario: 必須の項目を省略すると、入力エラーを返す
      Given エージェントが pecot-visual の MCP サーバに接続している
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {}
        """
      Then 結果の `isError` が `true` になり、`content` に、`input_path` が必要であることが記載される

    @component-integration
    Scenario: 相対パスを指定すると、ファイルを作成せずに invalid-path のエラーを返す
      Given 作業ディレクトリに、図 `flow.drawio` が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "flow.drawio", "out_path": "/work/flow.drawio.html", "png": false}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-path` になり、`invalidPaths` に `input_path=flow.drawio` がある
      And `/work/flow.drawio.html` は作成されない

  @req-pecot-visual-external-interface-004
  Rule: 複数の呼び出しを同時に受信すると、MCP サーバは、呼び出しの順番でツールを実行する

    @component-integration
    Scenario: 2 つのツールを順番に呼び出すと、呼び出しの順番に結果を返す
      Given エージェントが pecot-visual の MCP サーバに接続している
      When エージェントが、完了まで 5 秒を要するツールを呼び出し、その完了を待たずに、1 秒未満で完了するツールを呼び出す
        """
        {"name": "five_seconds_tool", "arguments": {}}
        {"name": "quick_tool", "arguments": {}}
        """
      Then 1 件目の結果が、2 件目の結果より先に返る

  @req-pecot-visual-external-interface-005
  Rule: ツールは、進捗の通知を指定した呼び出しが完了するまで、実行の順番を待つ間も、進捗を 10 秒間隔で通知する

    @component-integration
    Scenario: 実行の順番を待つ間も、実行中も、進捗を 10 秒間隔で通知する
      Given 同じ MCP サーバで、完了まで 20 秒以上を要するツールが実行されている
      When エージェントが、`progressToken` を指定して、完了まで 20 秒以上を要する別のツールを呼び出す
        """
        {"name": "long_tool", "arguments": {}, "_meta": {"progressToken": 1}}
        """
      Then 実行の順番を待つ間、待機中であることを伝える通知が 10 秒間隔で届く
      And ツールの実行中も、完了するまで、通知が 10 秒間隔で届く

  @req-pecot-visual-external-interface-006
  Rule: 呼び出しを取り消すと、ツールは処理を停止し、その呼び出しの進捗を通知しない

    @component-integration
    Scenario: 実行の順番を待っている呼び出しを取り消すと、そのツールを実行しない
      Given `/work/flow.drawio` に図が保存されている
      And 同じ MCP サーバで、ほかのツールが実行されている
      And エージェントが次の入力で呼び出した `drawio_create` が、実行の順番を待っている
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html", "png": false}
        """
      When エージェントが `drawio_create` の呼び出しを取り消し、その後に実行中のツールが完了する
        """
        {"method": "notifications/cancelled"}
        """
      Then `/work/flow.drawio.html` は作成されない

    @component-integration
    Scenario: 実行中の呼び出しを取り消すと、処理を停止し、進捗を通知しない
      Given エージェントが `progressToken` と次の入力を指定して呼び出した `slide_create` が、テーマを取得している
        """
        {"project_dir": "/work/talk", "theme": "git+<リポジトリの URL>#v1.0.0"}
        """
      When エージェントがその呼び出しを取り消す
        """
        {"method": "notifications/cancelled"}
        """
      Then `/work/talk` は作成されない
      And 取り消しの後、その呼び出しの進捗の通知は届かない

  @req-pecot-visual-external-interface-007
  Rule: pecot-visual の MCP サーバは、すべてのスキルのファイルを、MCP の Resources と Skills Extension で提供する

    @component-integration
    Scenario: Resources の一覧を取得すると、すべてのスキルの SKILL.md を返す
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When クライアントが `resources/list` を呼び出す
        """
        {"method": "resources/list"}
        """
      Then 結果の `resources` に、すべてのスキルの `SKILL.md` の `uri`・`name`・`description`・`mimeType` がある

    @component-integration
    Scenario: Skills Extension でスキルの一覧を取得すると、すべてのスキルと、そのファイルの URI を返す
      Given Skills Extension に対応したクライアントが、pecot-visual の MCP サーバだけを使用している
      When クライアントが `skills/list` を呼び出す
        """
        {"method": "skills/list"}
        """
      Then 結果の `skills` に、すべてのスキルの `uri` と、`frontmatter` の `name`・`description` がある
      And スキルごとの `resources` に、そのスキルのすべてのファイルの `uri` がある

    @component-integration
    Scenario: スキルのファイルの URI を指定すると、そのファイルの内容を返す
      Given 利用者が、プラグインを導入していないクライアントに、pecot-visual の MCP サーバだけを追加している
      When クライアントが、Skills Extension の一覧にあるすべての URI を `resources/read` で読み出す
        """
        {"method": "resources/read"}
        """
      Then どの URI の `text` も、`plugins/pecot-visual/skills/` の同じパスのファイルと一致する

  @req-pecot-visual-external-interface-008
  Rule: スキルの重複を防ぐため、プラグインを導入した環境では、pecot-visual の MCP サーバはスキルを提供しない

    @system
    Scenario: プラグインを導入した Claude Code では、MCP サーバがスキルを提供しない
      Given 利用者が、Claude Code に pecot-visual のプラグインを導入している
      And プラグインの `.mcp.json` が、環境変数 `PECOTV_SKILLS` に `off` を指定している
      When Claude Code が、プラグインの `.mcp.json` の設定で pecot-visual の MCP サーバを起動し、接続する
        """
        {"method": "initialize"}
        """
      Then サーバの capability に、`resources` と Skills Extension が無い
      And ツールの一覧に、`skill_read` が無い

  @req-pecot-visual-external-interface-009
  Rule: pecot-visual の MCP サーバは、スキルを読み込めないと、起動せずに理由を標準エラー出力に表示する

    @system
    Scenario: スキルのファイルが無いと、起動せずに理由を表示する
      Given インストールされた pecot-visual の MCP サーバに、`skills/` のディレクトリが無い
      When クライアントが MCP サーバを起動する
        """
        pecot-visual-mcp
        """
      Then MCP サーバが終了コード 1 で終了する
      And 標準エラー出力に、`skills/` を読み込めなかった理由が表示される

  @req-pecot-visual-external-interface-010
  Rule: `.pecotv/.gitignore` を作成するフックは、対象のリポジトリを、Claude の作業ディレクトリ、セッションを開始したディレクトリの順序で決定する

    @system-integration
    Scenario: リポジトリのサブディレクトリ `web` で開始したセッションで v-drawio を実行すると、リポジトリのルートに `.pecotv/.gitignore` を作成する
      Given 利用者がリポジトリのサブディレクトリ `web` で Claude Code を起動した
      When 利用者が `/pecot-v:v-drawio` を実行する
        """
        {"hook_event_name": "UserPromptExpansion", "expansion_type": "slash_command", "command_name": "pecot-v:v-drawio", "command_args": "", "command_source": "plugin", "prompt": "/pecot-v:v-drawio", "cwd": "<リポジトリ>/web"}
        """
      Then リポジトリのルートに `.pecotv/.gitignore` が作成される
      And `web` に `.pecotv` のディレクトリが作成されない

    @system
    Scenario: Claude が Git リポジトリの外の `/tmp/export` で v-drawio を実行すると、セッションを開始したリポジトリに `.pecotv/.gitignore` を作成する
      Given 利用者がリポジトリのサブディレクトリ `web` で Claude Code を起動した
      And Claude が、Git リポジトリの外の `/tmp/export` に移動した
      When Claude が `pecot-v:v-drawio` のスキルを実行する
        """
        {"hook_event_name": "PreToolUse", "tool_name": "Skill", "tool_input": {"skill": "pecot-v:v-drawio"}, "cwd": "/tmp/export"}
        """
      Then リポジトリのルートに `.pecotv/.gitignore` が作成される

  @req-pecot-visual-external-interface-011
  Rule: `.pecotv/.gitignore` を作成するフックは、もし対象のリポジトリを決定できないなら、セッションを開始したディレクトリの直下のすべての Git リポジトリを対象にする

    @system-integration
    Scenario: 直下にリポジトリ `app` と `docs` があるディレクトリで v-drawio を実行すると、両方のリポジトリに `.pecotv/.gitignore` を作成する
      Given ディレクトリ `/home/user` は Git リポジトリでなく、直下にリポジトリ `app` と `docs` がある
      When 利用者が `/home/user` で開始したセッションで `/pecot-v:v-drawio` を実行する
        """
        {"hook_event_name": "UserPromptExpansion", "expansion_type": "slash_command", "command_name": "pecot-v:v-drawio", "command_args": "", "command_source": "plugin", "prompt": "/pecot-v:v-drawio", "cwd": "/home/user"}
        """
      Then `app` と `docs` に `.pecotv/.gitignore` が作成される
      And `/home/user` に `.pecotv` のディレクトリが作成されない

    @system-integration
    Scenario: 直下にも Git リポジトリが無い `/home/user/notes` で v-drawio を実行すると、`.pecotv/.gitignore` を作成しない
      Given ディレクトリ `/home/user/notes` は Git リポジトリでなく、直下に Git リポジトリが無い
      When 利用者が `/home/user/notes` で開始したセッションで `/pecot-v:v-drawio` を実行する
        """
        {"hook_event_name": "UserPromptExpansion", "expansion_type": "slash_command", "command_name": "pecot-v:v-drawio", "command_args": "", "command_source": "plugin", "prompt": "/pecot-v:v-drawio", "cwd": "/home/user/notes"}
        """
      Then `/home/user/notes` に `.pecotv/.gitignore` が作成されない

  @req-pecot-visual-external-interface-012
  Rule: `.pecotv/.gitignore` を作成するフックは、git がこのファイルを追跡している間、内容を変更しない

    @system-integration
    Scenario: git が追跡している `.pecotv/.gitignore` の内容が `tmp/` の 1 行だと、内容を変更しない
      Given 内容が `tmp/` の 1 行の `.pecotv/.gitignore` を、git が追跡している
      When 利用者が、そのリポジトリでセッションを開始する
        """
        {"hook_event_name": "SessionStart", "source": "startup", "cwd": "<リポジトリ>"}
        """
      Then `.pecotv/.gitignore` の内容が、`tmp/` の 1 行のままになる
      And `.pecotv/.gitignore` の修正の案内が、Claude に表示されない
