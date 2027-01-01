Feature: publish-npm

  @req-publish-npm-001
  Rule: `publish-npm.yml` は、main の変更ごとに、変更されたプラグインの MCP サーバの開発版だけを公開し、正式版の dist-tag `latest` を変更しない

    @system-integration @scenario-publish-npm-001
    Scenario: pecot-tools だけの変更を main に追加すると、pecot-tools の開発版だけを公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      When 開発者が、pecot-tools だけの変更を main に追加する
      Then 1.2.3 の次のバージョンの開発版として、pecot-tools が npm に公開される
      And pecot-tools の `latest` が変わらない
      And pecot-visual と pecot-workflow は公開されない

    @system-integration @scenario-publish-npm-002
    Scenario: 3 つのプラグインに共通の依存の変更を main に追加すると、3 つのプラグインの開発版を公開する
      When 開発者が、3 つのプラグインに共通の依存の変更を main に追加する
      Then pecot-visual・pecot-tools・pecot-workflow の開発版が、npm に公開される

    @system-integration @scenario-publish-npm-003
    Scenario: main の最新の commit だけを取得した環境で公開の内容を確認すると、npm パッケージの内容を表示する
      Given 開発版を公開する環境に、main の最新の commit だけがある
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージのファイル名が表示される
      And npm パッケージの中身のファイルの一覧が表示される

    @system @scenario-publish-npm-004
    Scenario: main 以外のブランチで開発版の公開を開始すると、main からだけ開始できることを表示して失敗する
      Given 開発者が、main 以外のブランチで作業している
      When 開発者が、そのブランチで開発版の公開を開始する
      Then 開発版の公開が失敗する
      And 開発版の公開は main からだけ開始できることが表示される
      And どの npm パッケージも公開されない

  @req-publish-npm-002
  Rule: `publish-npm.yml` は、以前の実行を再実行しても、開発版の dist-tag `next` を、以前のバージョンに変更しない

    @system @scenario-publish-npm-005
    Scenario: 12 回目の実行の開発版を公開した後に 10 回目の実行を再実行すると、`next` を変更せずに正常に終了する
      Given pecot-tools の `next` が、12 回目の実行の開発版になっている
      And npm に、10 回目の実行の開発版が公開されていない
      When 開発者が、10 回目の実行を再実行する
      Then 開発版の公開が正常に終了する
      And `next` がより新しい開発版であることが表示される
      And pecot-tools の `next` が変わらない

  @req-publish-npm-003
  Rule: MCP サーバの npm パッケージは、プラグインのすべてのツールを公開する

    @system-integration @scenario-publish-npm-006
    Scenario Outline: クライアントが <plugin> のツールの一覧を取得すると、インタフェース定義書のすべてのツールを返す
      Given リリースの処理で作成した <plugin> の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、<plugin> の MCP サーバからツールの一覧を取得する
      Then <plugin> のインタフェース定義書と同じ名前のツールが返る

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |
