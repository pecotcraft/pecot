Feature: 情報システム稼働環境

  @req-ci-runtime-environment-001
  Rule: MCP サーバの npm パッケージは、リポジトリのファイルを使用せずに、`npm install` だけで起動し、プラグインのすべてのツールを公開する

    @system-integration
    Scenario: pecot-tools の npm パッケージだけをインストールしたディレクトリで起動すると、インタフェース定義書のツールをすべて公開する
      Given リリースの処理で作成した pecot-tools の npm パッケージが、空のディレクトリに `npm install` でインストールされている
      When クライアントが `node_modules/.bin/pecot-tools-mcp` を起動し、`tools/list` を呼び出す
        """
        node_modules/.bin/pecot-tools-mcp
        """
      Then pecot-tools のインタフェース定義書と同じ名前のツールが返る
