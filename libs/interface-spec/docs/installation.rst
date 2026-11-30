インストール
============

Claude Code のプラグイン
------------------------

pecot-w・pecot-v・pecot-t は、Claude Code のマーケットプレイスから入れます。手順は、リポジトリの `README <https://github.com/pecotcraft/pecot#readme>`__ の「インストール」にあります。

claude.ai のプロジェクト
------------------------

pecot-c は、claude.ai のプロジェクトの coordinator が使うプラグインです。claude.ai のアカウントに入れます。

1. claude.ai の **Customize > Plugins** （https://claude.ai/customize/plugins）を開く
2. **Add > Add marketplace** に ``pecotcraft/pecot`` を入れる
3. 一覧の ``pecot-c`` と ``pecot-w`` を入れる
4. **Customize > Connectors** （https://claude.ai/customize/connectors）で **Add custom connector** を押し、次の名前と URL で足して、GitHub でサインインする

   - 名前: ``GitHub-projects``
   - URL: ``https://api.githubcopilot.com/mcp/x/all?features=issue_dependencies,mcp_apps_disable_form_deferral``

コネクタは、足した後に始めた会話とスレッドで読まれます。

新しい版は、**Customize > Plugins** の **Check for updates** で受け取ります。版が上がった後は、新しい会話で coordinator を始め直します。続いている会話では、版が変わったプラグインのスキルが動きません。

MCP のサーバだけを使う
----------------------

プラグインを入れずに、MCP のサーバだけを npm のパッケージで使えます。MCP のクライアントの設定に、使うサーバの 1 項目を足します。

.. list-table::
   :header-rows: 1

   * - サーバ
     - パッケージ
   * - ``pecot-workflow``
     - ``@pecot/workflow-mcp``
   * - ``pecot-visual``
     - ``@pecot/visual-mcp``
   * - ``pecot-tools``
     - ``@pecot/tools-mcp``

.. code-block:: json

   {
     "mcpServers": {
       "pecot-workflow": {
         "command": "npx",
         "args": ["-y", "--prefix=/", "@pecot/workflow-mcp"]
       },
       "pecot-visual": {
         "command": "npx",
         "args": ["-y", "--prefix=/", "@pecot/visual-mcp"]
       },
       "pecot-tools": {
         "command": "npx",
         "args": ["-y", "--prefix=/", "@pecot/tools-mcp"]
       }
     }
   }

- ``--prefix=/`` を付けます。pnpm の ``devEngines`` を宣言したリポジトリの中で起動すると、付けない npx は ``EBADDEVENGINES`` で止まります
- ``--prefix=/`` を付けると、リポジトリの ``.npmrc`` を読みません。registry・proxy・cafile は ``~/.npmrc`` に置きます
- パッケージは位置引数で渡します。``--package=`` で渡すと、npm が ``npm_config_package`` をサーバの子プロセスに残し、子の npx が別のパッケージを動かします
- 版を固定するときは、``@pecot/workflow-mcp@1.2.3`` のように版を付けます。``@next`` は、次の正式版の前の開発版です
- Windows の MCP クライアントからは、``command`` を ``wsl`` にし、``args`` の先頭に ``npx`` を足して、WSL2 の中で起動します。pecot-visual のツールのパスの引数には、Windows 形式のパスをそのまま渡せます
- プラグインのスキルとフックは働きません。pecot-visual のツールは、スキルの指示に従って使う前提です
- pecot-visual は、最初に ``runtime_setup`` のツールを 1 回呼び、スライドの変換と PNG の出力に使う依存を取得します。置き場は ``$XDG_DATA_HOME/pecot/pecot-visual/mcp-dist/`` （未設定なら ``~/.local/share/pecot/pecot-visual/mcp-dist/``）です。置き場を変えるときは、登録の ``env`` に ``PLUGIN_DATA`` を書きます
- ``runtime_setup`` の前でも使える pecot-visual のツールは、``drawio_create`` （PNG を出さないとき）・``evidence_create``・``slide_lint``・``slide_page``・``slide_theme`` です
