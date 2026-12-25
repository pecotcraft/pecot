Feature: 情報システム稼働環境

  @req-ci-runtime-environment-001
  Rule: 開発者が使用する開発コンテナは、公開サイトの内容を保管するブランチ `pages-store` を、`git fetch` で取得しない

    @system-integration
    Scenario: 保管用のブランチを取得済みの clone で 2 回起動すると、追跡する ref を削除し、次の fetch でも取得しない
      Given clone に、origin の `pages-store` を追跡する ref がある
      When 開発コンテナが 2 回起動し、その後に開発者が `git fetch --prune` を実行する
        """
        .devcontainer/exclude-pages-store.sh
        .devcontainer/exclude-pages-store.sh
        git fetch --prune
        """
      Then `refs/remotes/origin/pages-store` が無い
      And `origin/main` が、origin の main の新しい commit になる

    @system-integration
    Scenario: origin を設定していないリポジトリでは、正常に起動する
      Given リポジトリに、remote の `origin` が無い
      When 開発コンテナが起動する
        """
        .devcontainer/exclude-pages-store.sh
        """
      Then 終了コード 0 で終了し、`remote` の設定が追加されない

  @req-ci-runtime-environment-002
  Rule: MCP サーバの npm パッケージは、リポジトリのファイルを使用せずに、`npm install` だけで起動し、プラグインのすべてのツールを公開する

    @system-integration
    Scenario: pecot-tools の npm パッケージだけをインストールしたディレクトリで起動すると、インタフェース定義書のツールをすべて公開する
      Given リリースの処理で作成した pecot-tools の npm パッケージが、空のディレクトリに `npm install` でインストールされている
      When クライアントが `node_modules/.bin/pecot-tools-mcp` を起動し、`tools/list` を呼び出す
        """
        node_modules/.bin/pecot-tools-mcp
        """
      Then pecot-tools のインタフェース定義書と同じ名前のツールが返る
