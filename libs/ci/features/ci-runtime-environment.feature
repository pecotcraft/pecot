Feature: 情報システム稼働環境

  @req-ci-runtime-environment-001
  Rule: 開発者が使用する開発コンテナは、ドキュメントサイトの内容を保管するブランチ `pages-store` を、`git fetch` で取得しない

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

    @system
    Scenario: `pages-store` を取得の対象から除外していない clone で起動すると、除外する設定を追加し、追跡する ref を削除する
      Given clone の `remote.origin.fetch` に、`pages-store` を除外する設定が無い
      And clone に、`refs/remotes/origin/pages-store` がある
      When 開発コンテナが起動する
        """
        .devcontainer/exclude-pages-store.sh
        """
      Then `remote.origin.fetch` に `^refs/heads/pages-store` が追加される
      And `refs/remotes/origin/pages-store` が削除される

  @req-ci-runtime-environment-002
  Rule: MCP サーバの npm パッケージは、リポジトリのファイルを使用せずに、`npm install` だけで起動する

    @system-integration
    Scenario: `cli/dist` が存在しない状態で作成した npm パッケージをインストールすると、MCP サーバが起動する
      Given pecot-tools に、MCP サーバの build の出力先 `cli/dist` が存在しない
      And リリースの処理が、その状態から pecot-tools の npm パッケージを作成した
      And その npm パッケージが、空のディレクトリに `npm install` でインストールされている
      When クライアントが `node_modules/.bin/pecot-tools-mcp` を起動し、`initialize` を呼び出す
        """
        node_modules/.bin/pecot-tools-mcp
        """
      Then `serverInfo` の `name` が `pecot-tools` の応答が返る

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
  Rule: 開発者が作成する開発コンテナは、作成のときに、`pnpm-lock.yaml` のとおりの依存と、commit と push のときに実行される hook を導入する

    @system-integration
    Scenario: 開発コンテナを作成すると、3 つの種類の hook が導入される
      Given リポジトリに、`core.hooksPath` の設定が無い
      When 開発者が、開発コンテナを作成する
        """
        bash .devcontainer/post-create.sh
        """
      Then `pre-commit`・`commit-msg`・`pre-push` の hook が、リポジトリに導入される

  @req-ci-runtime-environment-005
  Rule: クラウドの環境の Setup script は、スレッドを開始する前に、既定の Node.js を 24 に変更する。Git の hook も導入する。eval が使用する bubblewrap と socat、japanese-writing スキルが使用する KNP も導入する。どれかに失敗しても、警告を表示して終了コード 0 で終了し、スレッドを開始できるようにする

    @system
    Scenario: Node.js 24 が無くても、警告を表示して終了コード 0 で終了する
      Given クラウドの環境に、Node.js 24 が無い
      When クラウドの環境が、Setup script を実行する
        """
        bash .devcontainer/cloud-setup.sh $OPT
        """
      Then `kept the default Node` を含む警告が表示される
      And Setup script が、終了コード 0 で終了する

  @req-ci-runtime-environment-006
  Rule: Claude Code が作成した worktree では、セッションの開始のときに、`setup.sh` を 1 回だけ実行して依存を導入する。`setup.sh` が失敗したときと、時間切れで `setup.sh` を中止したときは、警告をセッションのコンテキストに追加し、次のセッションの開始のときに実行し直す

    @system-integration
    Scenario: `setup.sh` が成功した worktree では、次のセッションで実行しない
      Given worktree の前のセッションの開始のときに、`setup.sh` が成功している
      When 開発者が、その worktree でセッションを開始する
        """
        bash libs/ci/bin/claude-worktree-setup.sh
        """
      Then `setup.sh` は実行されない

    @system-integration
    Scenario: `setup.sh` が時間切れになると、警告を追加し、次のセッションで実行し直す
      Given worktree の `setup.sh` が、制限の時間内に終了しない
      When 開発者が、その worktree でセッションを開始する
        """
        bash libs/ci/bin/claude-worktree-setup.sh
        """
      Then `the worktree setup command timed out` を含む警告が、セッションのコンテキストに追加される
      And 次のセッションの開始のときに、`setup.sh` が実行される

  @req-ci-runtime-environment-007
  Rule: クラウドの環境の Setup script は、yomiyasu を clone の `.claude/skills/yomiyasu/` に取得する

    @system
    Scenario: Setup script を実行すると、clone に yomiyasu が取得される
      Given clone に `.claude/skills/yomiyasu/` が無い
      And clone の `package.json` が、pnpm だけを許可している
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
      And clone の `package.json` が、pnpm だけを許可している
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

  @req-ci-runtime-environment-008
  Rule: pecot-visual の npm パッケージは、バージョンが一致するプラグインのスキルを提供する

    @system-integration
    Scenario: npm パッケージだけをインストールしたディレクトリで起動すると、同じ commit のスキルを返す
      Given リリースの処理で作成した pecot-visual の npm パッケージが、空のディレクトリに `npm install` でインストールされている
      When クライアントが `node_modules/.bin/pecot-visual-mcp` を起動し、スキルのすべてのファイルを `resources/read` で読む
        """
        node_modules/.bin/pecot-visual-mcp
        """
      Then どのファイルの内容も、npm パッケージを作成した commit の `plugins/pecot-visual/skills/` のファイルと一致する

  @req-ci-runtime-environment-009
  Rule: MCP サーバのリリースの処理は、もし依存に OS か CPU を限定するパッケージがあるなら、npm パッケージを公開せずに、失敗として終了する

    @system-integration
    Scenario: macOS だけで動作する `fsevents` が依存に含まれると、`fsevents` を表示して失敗する
      Given pecot-tools の依存に `chokidar` 3.6.0 があり、`chokidar` が `fsevents` に依存している
      And HEAD に、pecot-tools のリリースのタグと、そのタグの Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、`audit-mcp-dist.sh` で正常終了している
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh
        """
      Then 「OS か CPU を限定する依存は同梱できません」と `node_modules/fsevents` が表示される
      And 終了コードが 1 になる
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

  @req-ci-runtime-environment-010
  Rule: pecot-workflow の npm パッケージは、バージョンが一致するプラグインのテンプレートを提供する

    @system-integration
    Scenario: pecot-workflow の npm パッケージだけをインストールしたディレクトリで起動すると、計画のコメントのテンプレートを返す
      Given リリースの処理で作成した pecot-workflow の npm パッケージが、空のディレクトリに `npm install` でインストールされている
      When クライアントが `node_modules/.bin/pecot-workflow-mcp` を起動し、`pecot-template://comment/plan` を `resources/read` で読む
        """
        node_modules/.bin/pecot-workflow-mcp
        """
      Then npm パッケージを作成した commit の `plugins/pecot-workflow/cli/templates/comment/plan.md` と同じ内容が返る

  @req-ci-runtime-environment-011
  Rule: pecot-visual の npm パッケージは、利用者のリポジトリの devEngines に pnpm の指定がある間、プラグインに登録した npx で実行されると、MCP サーバを起動する

    @system-integration
    Scenario: devEngines に pnpm を指定したリポジトリで npx を初めて実行すると、MCP サーバが応答する
      Given 利用者のリポジトリの `package.json` の `devEngines` に、`pnpm` が指定されている
      And リリースの処理が pecot-visual の npm パッケージを作成した
      When Claude Code がそのリポジトリで `npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>` を実行して接続する
        """
        npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>
        """
      Then `serverInfo` の `name` が `pecot-visual` の応答が返る

    @system-integration
    Scenario: devEngines に pnpm を指定したリポジトリで npx をもう一度実行すると、2 回目も MCP サーバが応答する
      Given 利用者のリポジトリの `package.json` の `devEngines` に、`pnpm` が指定されている
      And リリースの処理が pecot-visual の npm パッケージを作成した
      And Claude Code がそのリポジトリで同じコマンドを 1 回実行した
      When Claude Code がそのリポジトリで `npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>` を実行して接続する
        """
        npx --prefix=${CLAUDE_PLUGIN_DATA} -y @pecot/visual-mcp@<バージョン>
        """
      Then `serverInfo` の `name` が `pecot-visual` の応答が返る
