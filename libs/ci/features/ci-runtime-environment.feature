Feature: 情報システム稼働環境

  @req-ci-runtime-environment-001
  Rule: 開発者が使用する開発コンテナは、ドキュメントサイトの内容を保管するブランチ `pages-store` を、`git fetch` で取得しない

    @system-integration @scenario-ci-runtime-environment-001
    Scenario: 保管用のブランチを取得済みのリポジトリで開発コンテナを起動すると、保管用のブランチを削除し、次の更新でも取得しない
      Given 開発者のリポジトリに、取得済みの保管用のブランチがある
      And 開発コンテナが、2 回起動した
      When 開発者が、リモートのリポジトリの更新を取得する
      Then 開発者のリポジトリに、保管用のブランチが無い
      And main の新しい commit が取得される

    @system-integration @scenario-ci-runtime-environment-002
    Scenario: リモートのリポジトリの設定が無いと、設定を追加せずに正常に起動する
      Given 開発者のリポジトリに、リモートのリポジトリの設定が無い
      When 開発者が、開発コンテナを起動する
      Then 開発コンテナが正常に起動する
      And リモートのリポジトリの設定が追加されない

    @system @scenario-ci-runtime-environment-003
    Scenario: 保管用のブランチを取得の対象から除外する設定が無いと、設定を追加し、取得済みの保管用のブランチを削除する
      Given 開発者のリポジトリに、保管用のブランチを取得の対象から除外する設定が無い
      And 開発者のリポジトリに、保管用のブランチが取得されている
      When 開発者が、開発コンテナを起動する
      Then 保管用のブランチを取得の対象から除外する設定が追加される
      And 取得されていた保管用のブランチが削除される

  @req-ci-runtime-environment-002
  Rule: MCP サーバの npm パッケージは、リポジトリのファイルを使用せずに、`npm install` だけで起動する

    @system-integration @scenario-ci-runtime-environment-004
    Scenario: MCP サーバの build の結果が無い状態で npm パッケージを作成しても、インストールした MCP サーバが起動する
      Given pecot-tools に、MCP サーバの build の結果が無い
      And その状態から作成した pecot-tools の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、pecot-tools の MCP サーバに接続する
      Then pecot-tools の MCP サーバが応答する

  @req-ci-runtime-environment-003
  Rule: MCP サーバの npm パッケージは、公開の時点で解決した依存のバージョンを、利用者の環境にインストールする

    @system-integration @scenario-ci-runtime-environment-005
    Scenario: npm パッケージの公開の後に依存の新しいバージョンが公開されると、公開の時点のバージョンの依存をインストールする
      Given リリースの処理で作成した pecot-tools の npm パッケージがある
      And npm パッケージの公開の後に、依存するパッケージの新しいバージョンが npm に公開された
      When 利用者が、pecot-tools の npm パッケージをインストールする
      Then 公開の時点のバージョンの依存がインストールされる

  @req-ci-runtime-environment-004
  Rule: 開発者が作成する開発コンテナは、作成のときに、`pnpm-lock.yaml` のとおりの依存と、commit と push のときに実行される hook を導入する

    @system-integration @scenario-ci-runtime-environment-006
    Scenario: 開発コンテナを作成すると、commit と push のときに実行される hook を導入する
      Given 開発者のリポジトリに、hook の配置先の設定が無い
      When 開発者が、開発コンテナを作成する
      Then commit のときに実行される 2 種類の hook が導入される
      And push のときに実行される hook が導入される

  @req-ci-runtime-environment-005
  Rule: クラウドの環境の Setup script は、スレッドを開始する前に、既定の Node.js を 24 に変更する。Git の hook も導入する。eval が使用する bubblewrap と socat、japanese-writing スキルが使用する KNP も導入する。どれかに失敗しても、警告を表示して終了コード 0 で終了し、スレッドを開始できるようにする

    @system @scenario-ci-runtime-environment-007
    Scenario: クラウドの環境に Node.js 24 が無いと、警告を表示して終了コード 0 で終了する
      Given クラウドの環境に、Node.js 24 が無い
      When クラウドの環境が、Setup script を実行する
      Then 既定の Node.js を変更しなかったことが、警告として表示される
      And Setup script が終了コード 0 で終了する

  @req-ci-runtime-environment-006
  Rule: Claude Code が作成した worktree では、セッションの開始のときに、`setup.sh` を 1 回だけ実行して依存を導入する。`setup.sh` が失敗したときと、時間切れで `setup.sh` を中止したときは、警告をセッションのコンテキストに追加し、次のセッションの開始のときに実行し直す

    @system-integration @scenario-ci-runtime-environment-008
    Scenario: 前のセッションで依存の導入に成功すると、次のセッションの開始のときに依存を導入しない
      Given worktree の前のセッションの開始のときに、依存の導入が成功した
      When 開発者が、その worktree でセッションを開始する
      Then 依存の導入が実行されない

    @system-integration @scenario-ci-runtime-environment-009
    Scenario: 依存の導入が時間切れになると、警告を追加し、次のセッションの開始のときにもう一度導入する
      Given worktree の依存の導入が、制限の時間内に終了しない
      When 開発者が、その worktree でセッションを開始する
      Then 依存の導入の時間切れの警告が、セッションのコンテキストに追加される
      And 次のセッションの開始のときに、依存の導入が実行される

  @req-ci-runtime-environment-007
  Rule: クラウドの環境の Setup script は、yomiyasu を clone の `.claude/skills/yomiyasu/` に取得する

    @system @scenario-ci-runtime-environment-010
    Scenario: yomiyasu の取得元が yomiyasu を返すと、clone に yomiyasu を取得する
      Given clone に、`.claude/skills/yomiyasu/` が無い
      And clone のパッケージマネージャーが、pnpm だけに限定されている
      And yomiyasu の取得元が、yomiyasu を返す
      When クラウドの環境が、Setup script を実行する
      Then clone の `.claude/skills/yomiyasu/` に、yomiyasu が取得される
      And Setup script が終了コード 0 で終了する

    @system-integration @scenario-ci-runtime-environment-011
    Scenario: 実際の取得元に接続すると、clone に yomiyasu を取得する
      Given clone に、`.claude/skills/yomiyasu/` が無い
      And clone のパッケージマネージャーが、pnpm だけに限定されている
      When クラウドの環境が、Setup script を実行する
      Then clone の `.claude/skills/yomiyasu/` に、yomiyasu が取得される
      And Setup script が終了コード 0 で終了する

    @system @scenario-ci-runtime-environment-012
    Scenario: yomiyasu の取得元に接続できないと、警告を表示して終了コード 0 で終了する
      Given クラウドの環境から、yomiyasu の取得元に接続できない
      When クラウドの環境が、Setup script を実行する
      Then yomiyasu を取得できなかったことが、警告として表示される
      And clone に、`.claude/skills/yomiyasu/` が無い
      And Setup script が終了コード 0 で終了する

    @system @scenario-ci-runtime-environment-013
    Scenario: yomiyasu の取得元が応答を返さないと、取得を中止して終了コード 0 で終了する
      Given yomiyasu の取得元が、応答を返さない
      When クラウドの環境が、Setup script を実行する
      Then yomiyasu を取得できなかったことが、警告として表示される
      And yomiyasu の取得が、開始から 70 秒以内に中止される
      And Setup script が終了コード 0 で終了する

  @req-ci-runtime-environment-008
  Rule: pecot-visual の npm パッケージは、バージョンが一致するプラグインのスキルを提供する

    @system-integration @scenario-ci-runtime-environment-014
    Scenario: クライアントがスキルのファイルを読み取ると、npm パッケージを作成した commit のスキルを返す
      Given リリースの処理で作成した pecot-visual の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、スキルのすべてのファイルを読み取る
      Then npm パッケージを作成した commit のスキルと同じ内容が返る

  @req-ci-runtime-environment-009
  Rule: MCP サーバのリリースの処理は、もし依存に OS か CPU を限定するパッケージがあるなら、npm パッケージを公開せずに、失敗として終了する

    @system-integration @scenario-ci-runtime-environment-015
    Scenario: macOS だけで動作する fsevents が依存に含まれると、npm パッケージを公開せずに失敗する
      Given pecot-tools の依存に、macOS だけで動作する fsevents が含まれている
      And pecot-tools のリリースのタグがある
      And pecot-tools の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And OS か CPU を限定する依存として、fsevents が表示される
      And npm パッケージが公開されない

  @req-ci-runtime-environment-010
  Rule: pecot-workflow の npm パッケージは、バージョンが一致するプラグインのテンプレートを提供する

    @system-integration @scenario-ci-runtime-environment-016
    Scenario: クライアントが計画のコメントのテンプレートを読み取ると、npm パッケージを作成した commit のテンプレートを返す
      Given リリースの処理で作成した pecot-workflow の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、計画のコメントのテンプレートを読み取る
      Then npm パッケージを作成した commit のテンプレートと同じ内容が返る

  @req-ci-runtime-environment-011
  Rule: pecot-visual の npm パッケージは、利用者のリポジトリの devEngines に pnpm の指定がある間、プラグインに登録した npx で実行されると、MCP サーバを起動する

    @system-integration @scenario-ci-runtime-environment-017
    Scenario: devEngines に pnpm を指定したリポジトリで初めて接続すると、MCP サーバが応答する
      Given 利用者のリポジトリの devEngines に、pnpm が指定されている
      And リリースの処理で作成した pecot-visual の npm パッケージがある
      When Claude Code が、そのリポジトリで pecot-visual の MCP サーバに接続する
      Then pecot-visual の MCP サーバが応答する

    @system-integration @scenario-ci-runtime-environment-018
    Scenario: devEngines に pnpm を指定したリポジトリでもう一度接続すると、2 回目も MCP サーバが応答する
      Given 利用者のリポジトリの devEngines に、pnpm が指定されている
      And リリースの処理で作成した pecot-visual の npm パッケージがある
      And Claude Code が、そのリポジトリで pecot-visual の MCP サーバに 1 回接続した
      When Claude Code が、そのリポジトリで pecot-visual の MCP サーバに接続する
      Then pecot-visual の MCP サーバが応答する
