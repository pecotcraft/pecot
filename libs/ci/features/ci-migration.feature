Feature: 移行

  @req-ci-migration-001
  Rule: リリースの処理は、リリースしたバージョンの MCP サーバだけを、npm に公開する

    @system-integration @github @scenario-ci-migration-001
    Scenario: GitHub のリポジトリに pecot-tools 1.2.3 の Release があると、npm パッケージを添付し、npm への公開を開始する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system-integration @scenario-ci-migration-002
    Scenario: pecot-tools 1.2.3 のリリースのタグが無いと、npm パッケージを公開せずに正常に終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools のリリースのタグが無い
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And npm パッケージが公開されない

    @system-integration @github @scenario-ci-migration-003
    Scenario: GitHub のリポジトリに pecot-tools 1.2.3 の Release が無いと、npm パッケージを公開せずに失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release が無い
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And Release を確認できない理由が表示される
      And npm パッケージが公開されない

    @system-integration @scenario-ci-migration-004
    Scenario: リリースの前に公開の内容を確認すると、npm パッケージの中身と公開のコマンドを表示し、公開しない
      Given pecot-tools のリリースのタグが無い
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージのファイル名が表示される
      And npm パッケージの中身のファイルの一覧が表示される
      And Release への添付と npm への公開を開始するコマンドが表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-005
    Scenario: pecot-workflow 1.2.3 のリリースのタグだけがあると、pecot-tools の npm パッケージを公開せずに正常に終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-workflow 1.2.3 のリリースのタグだけがある
      When GitHub が、pecot-tools の npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And pecot-tools 1.2.3 のリリースのタグが無いことを示すメッセージが表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-006
    Scenario: pecot-tools 1.2.3 の Release に 1.2.2 の npm パッケージが添付されていると、公開せずに失敗する
      Given pecot-tools 1.2.3 の Release に、1.2.2 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm への公開が失敗する
      And npm パッケージとリリースのバージョンの不一致が表示される
      And npm に、pecot-tools 1.2.3 が公開されない

    @system @scenario-ci-migration-007
    Scenario: pecot-tools 1.2.3 の Release があると、作成した npm パッケージを添付し、npm への公開を開始する
      Given pecot-tools 1.2.3 の Release がある
      And npm パッケージのファイルが作成される
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system @scenario-ci-migration-008
    Scenario: pecot-tools 1.2.3 の Release が無いと、Release を確認できない理由を表示し、公開せずに失敗する
      Given pecot-tools 1.2.3 の Release が無い
      And npm パッケージのファイルが作成される
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And Release を確認できない理由が表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-009
    Scenario: npm パッケージのファイルが作成されないと、添付せずに失敗する
      Given npm パッケージの作成が、正常に終了する
      And npm パッケージのファイルが作成されない
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And npm パッケージのファイルが作成されなかったことを示すメッセージが表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-010
    Scenario: pecot-workflow 1.2.3 のリリースのタグがあると、workflow-core を含む npm パッケージを添付し、npm への公開を開始する
      Given pecot-workflow 1.2.3 のリリースのタグがある
      And pecot-workflow 1.2.3 の Release がある
      And pecot-workflow のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-workflow 1.2.3 の npm パッケージが添付される
      And 添付された npm パッケージに、build した MCP サーバが含まれる
      And 添付された npm パッケージに、build した workflow-core が含まれる
      And pecot-workflow 1.2.3 の npm への公開が開始される

    @system @scenario-ci-migration-011
    Scenario: pecot-visual 1.2.3 のリリースのタグがあると、pecot-visual の npm パッケージを添付し、npm への公開を開始する
      Given pecot-visual 1.2.3 のリリースのタグがある
      And pecot-visual 1.2.3 の Release がある
      And pecot-visual のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-visual 1.2.3 の npm パッケージが添付される
      And pecot-visual 1.2.3 の npm への公開が開始される

  @req-ci-migration-002
  Rule: リリースの処理は、git にコミットしていない変更を含む npm パッケージを公開しない

    @system-integration @scenario-ci-migration-012
    Scenario: pecot-tools にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-013
    Scenario: git に追加していないファイルが pecot-tools にあると、ファイルのパスを表示して失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools に、git に追加していないファイルがある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And git に追加していないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-014
    Scenario: pecot-workflow が同梱する workflow-core にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-workflow 1.2.3 のリリースのタグがある
      And pecot-workflow が同梱する workflow-core に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @scenario-ci-migration-015
    Scenario: pecot-visual が同梱する text-rules にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-visual 1.2.3 のリリースのタグがある
      And pecot-visual が同梱する text-rules に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

  @req-ci-migration-003
  Rule: リリースの処理は、途中で失敗しても、同じバージョンで再実行できる

    @system-integration @github @scenario-ci-migration-016
    Scenario: 前の実行が npm パッケージを添付した Release への添付を開始すると、npm パッケージを置き換える
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release に、前の実行の npm パッケージが添付されている
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And 前の実行の npm パッケージが、新しい npm パッケージに置き換えられる
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system @scenario-ci-migration-017
    Scenario: 公開済みの pecot-tools 1.2.3 の公開をもう一度開始すると、公開済みであることを表示して正常に終了する
      Given npm に、pecot-tools 1.2.3 が公開されている
      When 開発者が、pecot-tools 1.2.3 の npm への公開をもう一度開始する
      Then npm への公開が正常に終了する
      And 公開済みのバージョンであることが表示される
      And npm の pecot-tools 1.2.3 が変わらない

  @req-ci-migration-004
  Rule: 配布物を変更する PR は、version plan が無ければ、main に追加しない

    @system-integration @scenario-ci-migration-018
    Scenario: version plan の無い PR が pecot-tools の配布物を変更すると、必須のチェックが失敗する
      Given PR が、pecot-tools の配布物のソースコードを変更している
      And PR に、version plan が無い
      When GitHub が、PR の version plan の確認を開始する
      Then version plan の必須のチェックが失敗する

  @req-ci-migration-005
  Rule: リリースしたプラグインは、プラグインと同じバージョンの MCP サーバの npm パッケージを起動する

    @system-integration @scenario-ci-migration-019
    Scenario: pecot-tools 1.2.3 を patch で更新するリリースを開始すると、プラグインと npm パッケージのバージョンが 1.2.4 になる
      Given pecot-tools のバージョンが、1.2.3 になっている
      And main に、pecot-tools のバージョンを patch で更新する version plan がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then pecot-tools のバージョンが、1.2.4 になる
      And pecot-tools が起動する npm パッケージのバージョンが、1.2.4 になる

  @req-ci-migration-006
  Rule: リリースの処理は、もし Release の確認か依存の照合に失敗したなら、`attach-mcp-tgz.yml` の起動を案内する

    @system @scenario-ci-migration-020
    Scenario: pecot-tools 1.2.3 の Release が無いと、Release の作成の後に `attach-mcp-tgz.yml` を起動することを案内する
      Given pecot-tools 1.2.3 の Release が無い
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release を作成した後に `attach-mcp-tgz.yml` を起動する案内が表示される

    @system @scenario-ci-migration-021
    Scenario: 脆弱性を確認した依存と npm パッケージの依存が異なると、`attach-mcp-tgz.yml` の起動を案内する
      Given 脆弱性の確認の後に、pecot-tools の依存の新しいバージョンが npm に公開された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then `attach-mcp-tgz.yml` を起動する案内が表示される
