Feature: 開発版の公開

  @REPO-WORKFLOW-PRERELEASE-001
  Rule: `publish-npm.yml` は、main の変更ごとに、変更されたプラグインの MCP サーバの開発版だけを公開し、正式版の dist-tag `latest` を変更しない

    @system-integration @REPO-WORKFLOW-PRERELEASE-001-001
    Scenario: pecot-tools だけの変更を main に追加すると、pecot-tools の開発版だけを公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      When 開発者が、pecot-tools だけの変更を main に追加する
      Then 1.2.3 の次のバージョンの開発版として、pecot-tools が npm に公開される
      And pecot-tools の `latest` が変わらない
      And pecot-visual と pecot-workflow は公開されない

    @system-integration @REPO-WORKFLOW-PRERELEASE-001-002
    Scenario: 3 つのプラグインに共通の依存の変更を main に追加すると、3 つのプラグインの開発版を公開する
      When 開発者が、3 つのプラグインに共通の依存の変更を main に追加する
      Then pecot-visual・pecot-tools・pecot-workflow の開発版が、npm に公開される

    @system-integration @REPO-WORKFLOW-PRERELEASE-001-003
    Scenario: main の最新の commit だけを取得した環境で公開の内容を確認すると、npm パッケージの内容を表示する
      Given 開発版を公開する環境に、main の最新の commit だけがある
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージのファイル名が表示される
      And npm パッケージの中身のファイルの一覧が表示される

    @system @REPO-WORKFLOW-PRERELEASE-001-004
    Scenario: main 以外のブランチで開発版の公開を開始すると、main からだけ開始できることを表示して失敗する
      Given 開発者が、main 以外のブランチで作業している
      When 開発者が、そのブランチで開発版の公開を開始する
      Then 開発版の公開が失敗する
      And 開発版の公開は main からだけ開始できることが表示される
      And どの npm パッケージも公開されない

  @REPO-WORKFLOW-PRERELEASE-002
  Rule: `publish-npm.yml` は、以前の実行を再実行しても、開発版の dist-tag `next` を、以前のバージョンに変更しない

    @system @REPO-WORKFLOW-PRERELEASE-002-001
    Scenario: 12 回目の実行の開発版を公開した後に 10 回目の実行を再実行すると、`next` を変更せずに正常に終了する
      Given pecot-tools の `next` が、12 回目の実行の開発版になっている
      And npm に、10 回目の実行の開発版が公開されていない
      When 開発者が、10 回目の実行を再実行する
      Then 開発版の公開が正常に終了する
      And `next` がより新しい開発版であることが表示される
      And pecot-tools の `next` が変わらない

  @REPO-WORKFLOW-PRERELEASE-003
  Rule: MCP サーバの開発版の公開は、一緒にインストールされるパッケージが、重大度が high 以上の脆弱性を持っていても中止されず、件数を警告として表示する

    @system-integration @REPO-WORKFLOW-PRERELEASE-003-001
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、警告を表示して開発版を公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージのうち 1 件に、重大度が high の脆弱性がある
      When 開発者が、pecot-tools だけの変更を main に追加する
      Then 重大度が high 以上の脆弱性のあるパッケージの件数として、1 件が警告に表示される
      And 1.2.3 の次のバージョンの開発版として、pecot-tools が npm に公開される

    @system-integration @REPO-WORKFLOW-PRERELEASE-003-002
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、開発版の脆弱性の確認が警告を表示して正常に終了する
      Given pecot-visual と一緒に利用者の環境へインストールされるパッケージのうち 1 件に、重大度が high の脆弱性がある
      When GitHub が、開発版の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 重大度が high 以上の脆弱性のあるパッケージの件数として、1 件が警告に表示される
