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
    Scenario Outline: <plugin> の npm パッケージだけをインストールしたディレクトリで起動すると、インタフェース定義書のツールをすべて公開する
      Given リリースの処理で作成した <plugin> の npm パッケージが、空のディレクトリに `npm install` でインストールされている
      When クライアントが `node_modules/.bin/<plugin>-mcp` を起動し、`tools/list` を呼び出す
        """
        node_modules/.bin/<plugin>-mcp
        """
      Then <plugin> のインタフェース定義書と同じ名前のツールが返る

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |

  @req-ci-runtime-environment-003
  Rule: MCP サーバの npm パッケージは、公開の時点で解決した依存のバージョンを、利用者の環境にインストールする

    @system-integration
    Scenario: npm パッケージの公開の後に、依存するパッケージのバージョンが npm で更新されても、公開の時点のバージョンがインストールされる
      Given リリースの処理で作成した pecot-tools の npm パッケージがある
      And npm パッケージの公開の後に、依存するパッケージのバージョンが npm で更新されている
      When 利用者が、空のディレクトリで、npm 12 の `npm install` で npm パッケージをインストールする
        """
        npx --yes npm@12 install "$PACKAGE" --registry="$REGISTRY"
        """
      Then インストールされた依存のバージョンが、公開の時点で解決したバージョンと同じになる

  @req-ci-runtime-environment-004
  Rule: クラウドの環境の Setup script は、yomiyasu を clone の `.claude/skills/yomiyasu/` に取得する

    @system
    Scenario: Setup script を実行すると、clone に yomiyasu が取得される
      Given clone に `.claude/skills/yomiyasu/` が無い
      And yomiyasu の取得元が、yomiyasu を返す
      When クラウドの環境が Setup script を実行する
        """
        bash .devcontainer/cloud-setup.sh
        """
      Then clone に `.claude/skills/yomiyasu/SKILL.md` がある
      And Setup script が終了コード 0 で終了する

    @system-integration
    Scenario: Setup script を実行すると、skills の CLI が clone に yomiyasu を取得する
      Given clone に `.claude/skills/yomiyasu/` が無い
      When クラウドの環境が Setup script を実行する
        """
        bash .devcontainer/cloud-setup.sh
        """
      Then clone に `.claude/skills/yomiyasu/SKILL.md` がある
      And Setup script が終了コード 0 で終了する

    @system
    Scenario: yomiyasu の取得元に接続できないと、理由を出力して正常に終了する
      Given クラウドの環境から、yomiyasu の取得元に接続できない
      When クラウドの環境が Setup script を実行する
        """
        bash .devcontainer/cloud-setup.sh
        """
      Then 標準エラー出力に、Setup script が yomiyasu を取得できなかったことが出力される
      And clone に `.claude/skills/yomiyasu/` が無い
      And Setup script が終了コード 0 で終了する

    @system
    Scenario: yomiyasu の取得元が応答を返さないと、取得を打ち切って正常に終了する
      Given yomiyasu の取得元が応答を返さない
      When クラウドの環境が Setup script を実行する
        """
        bash .devcontainer/cloud-setup.sh
        """
      Then 標準エラー出力に、Setup script が yomiyasu を取得できなかったことが出力される
      And Setup script が、取得の開始から 70 秒以内に終了コード 0 で終了する
