Feature: 移行

  @CI-ALL-MIGRATION-001
  Rule: リリースの処理は、リリースしたバージョンの MCP サーバだけを、npm に公開する

    @system-integration @github @CI-ALL-MIGRATION-001-001
    Scenario: GitHub のリポジトリに pecot-tools 1.2.3 の Release があると、npm パッケージを添付し、npm への公開を開始する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system-integration @CI-ALL-MIGRATION-001-002
    Scenario: pecot-tools 1.2.3 のリリースのタグが無いと、npm パッケージを公開せずに正常に終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools のリリースのタグが無い
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And npm パッケージが公開されない

    @system-integration @github @CI-ALL-MIGRATION-001-003
    Scenario: GitHub のリポジトリに pecot-tools 1.2.3 の Release が無いと、npm パッケージを公開せずに失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release が無い
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And Release を確認できない理由が表示される
      And npm パッケージが公開されない

    @system-integration @CI-ALL-MIGRATION-001-004
    Scenario: リリースの前に公開の内容を確認すると、npm パッケージの中身と公開のコマンドを表示し、公開しない
      Given pecot-tools のリリースのタグが無い
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージのファイル名が表示される
      And npm パッケージの中身のファイルの一覧が表示される
      And Release への添付と npm への公開を開始するコマンドが表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-001-005
    Scenario: pecot-workflow 1.2.3 のリリースのタグだけがあると、pecot-tools の npm パッケージを公開せずに正常に終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-workflow 1.2.3 のリリースのタグだけがある
      When GitHub が、pecot-tools の npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And pecot-tools 1.2.3 のリリースのタグが無いことを示すメッセージが表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-001-006
    Scenario: pecot-tools 1.2.3 の Release に 1.2.2 の npm パッケージが添付されていると、公開せずに失敗する
      Given pecot-tools 1.2.3 の Release に、1.2.2 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm への公開が失敗する
      And npm パッケージとリリースのバージョンの不一致が表示される
      And npm に、pecot-tools 1.2.3 が公開されない

    @system @CI-ALL-MIGRATION-001-007
    Scenario: pecot-tools 1.2.3 の Release があると、作成した npm パッケージを添付し、npm への公開を開始する
      Given pecot-tools 1.2.3 の Release がある
      And npm パッケージのファイルが作成される
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system @CI-ALL-MIGRATION-001-008
    Scenario: pecot-tools 1.2.3 の Release が無いと、Release を確認できない理由を表示し、公開せずに失敗する
      Given pecot-tools 1.2.3 の Release が無い
      And npm パッケージのファイルが作成される
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And Release を確認できない理由が表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-001-009
    Scenario: npm パッケージのファイルが作成されないと、添付せずに失敗する
      Given npm パッケージの作成が、正常に終了する
      And npm パッケージのファイルが作成されない
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And npm パッケージのファイルが作成されなかったことを示すメッセージが表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-001-010
    Scenario: pecot-workflow 1.2.3 のリリースのタグがあると、workflow-core を含む npm パッケージを添付し、npm への公開を開始する
      Given pecot-workflow 1.2.3 のリリースのタグがある
      And pecot-workflow 1.2.3 の Release がある
      And pecot-workflow のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-workflow 1.2.3 の npm パッケージが添付される
      And 添付された npm パッケージに、build した MCP サーバが含まれる
      And 添付された npm パッケージに、build した workflow-core が含まれる
      And pecot-workflow 1.2.3 の npm への公開が開始される

    @system @CI-ALL-MIGRATION-001-011
    Scenario: pecot-visual 1.2.3 のリリースのタグがあると、pecot-visual の npm パッケージを添付し、npm への公開を開始する
      Given pecot-visual 1.2.3 のリリースのタグがある
      And pecot-visual 1.2.3 の Release がある
      And pecot-visual のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-visual 1.2.3 の npm パッケージが添付される
      And pecot-visual 1.2.3 の npm への公開が開始される

  @CI-ALL-MIGRATION-002
  Rule: リリースの処理は、git にコミットしていない変更を含む npm パッケージを公開しない

    @system-integration @CI-ALL-MIGRATION-002-001
    Scenario: pecot-tools にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-002-002
    Scenario: git に追加していないファイルが pecot-tools にあると、ファイルのパスを表示して失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools に、git に追加していないファイルがある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And git に追加していないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-002-003
    Scenario: pecot-workflow が同梱する workflow-core にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-workflow 1.2.3 のリリースのタグがある
      And pecot-workflow が同梱する workflow-core に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @CI-ALL-MIGRATION-002-004
    Scenario: pecot-visual が同梱する text-rules にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-visual 1.2.3 のリリースのタグがある
      And pecot-visual が同梱する text-rules に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

  @CI-ALL-MIGRATION-003
  Rule: リリースの処理は、途中で失敗しても、同じバージョンで再実行できる

    @system-integration @github @CI-ALL-MIGRATION-003-001
    Scenario: 前の実行が npm パッケージを添付した Release への添付を開始すると、npm パッケージを置き換える
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release に、前の実行の npm パッケージが添付されている
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And 前の実行の npm パッケージが、新しい npm パッケージに置き換えられる
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system @CI-ALL-MIGRATION-003-002
    Scenario: 公開済みの pecot-tools 1.2.3 の公開をもう一度開始すると、公開済みであることを表示して正常に終了する
      Given npm に、pecot-tools 1.2.3 が公開されている
      When 開発者が、pecot-tools 1.2.3 の npm への公開をもう一度開始する
      Then npm への公開が正常に終了する
      And 公開済みのバージョンであることが表示される
      And npm の pecot-tools 1.2.3 が変わらない

  @CI-ALL-MIGRATION-004
  Rule: 配布物を変更する PR は、version plan が無ければ、main に追加しない

    @system-integration @CI-ALL-MIGRATION-004-001
    Scenario: version plan の無い PR が pecot-tools の配布物を変更すると、必須のチェックが失敗する
      Given PR が、pecot-tools の配布物のソースコードを変更している
      And PR に、version plan が無い
      When GitHub が、PR の version plan の確認を開始する
      Then version plan の必須のチェックが失敗する

  @CI-ALL-MIGRATION-005
  Rule: リリースしたプラグインは、プラグインと同じバージョンの MCP サーバの npm パッケージを起動する

    @system-integration @CI-ALL-MIGRATION-005-001
    Scenario: pecot-tools 1.2.3 を patch で更新するリリースを開始すると、プラグインと npm パッケージのバージョンが 1.2.4 になる
      Given pecot-tools のバージョンが、1.2.3 になっている
      And main に、pecot-tools のバージョンを patch で更新する version plan がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then pecot-tools のバージョンが、1.2.4 になる
      And pecot-tools が起動する npm パッケージのバージョンが、1.2.4 になる

  @CI-ALL-MIGRATION-006
  Rule: リリースの処理は、もし Release の確認か依存の照合に失敗したなら、`attach-mcp-tgz.yml` の起動を案内する

    @system @CI-ALL-MIGRATION-006-001
    Scenario: pecot-tools 1.2.3 の Release が無いと、Release の作成の後に `attach-mcp-tgz.yml` を起動することを案内する
      Given pecot-tools 1.2.3 の Release が無い
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release を作成した後に `attach-mcp-tgz.yml` を起動する案内が表示される

    @system @CI-ALL-MIGRATION-006-002
    Scenario: 脆弱性を確認した依存と npm パッケージの依存が異なると、`attach-mcp-tgz.yml` の起動を案内する
      Given 脆弱性の確認の後に、pecot-tools の依存の新しいバージョンが npm に公開された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then `attach-mcp-tgz.yml` を起動する案内が表示される

  @CI-ALL-MIGRATION-007
  Rule: リリースは、プラグインの `plugin.json` と、ライブラリと pecot-actions の `package.json` のバージョンを、リリースしたバージョンに更新する

    @system-integration @CI-ALL-MIGRATION-007-001
    Scenario: 0.5.1 の pecot-coordinator を minor でリリースすると、`plugin.json` のバージョンを 0.6.0 に更新する
      Given pecot-coordinator の `plugin.json` のバージョンが、0.5.1 になっている
      And main に、pecot-coordinator を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then pecot-coordinator の `plugin.json` のバージョンが、0.6.0 になる
      And pecot-coordinator の `plugin.json` のほかの項目が変わらない

    @system-integration @CI-ALL-MIGRATION-007-002
    Scenario: 0.2.18 の text-rules を patch でリリースすると、`package.json` のバージョンを 0.2.19 に更新する
      Given text-rules の `package.json` のバージョンが、0.2.18 になっている
      And main に、text-rules を patch に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then text-rules の `package.json` のバージョンが、0.2.19 になる
      And text-rules の `package.json` のほかの項目が変わらない

  @CI-ALL-MIGRATION-008
  Rule: リリースは、pecot-actions のバージョンを更新すると、利用者に配布するワークフローが参照する action を、リリースしたバージョンに更新する

    @system-integration @CI-ALL-MIGRATION-008-001
    Scenario: 3.0.0 の pecot-actions を minor でリリースすると、利用者に配布するワークフローが参照する action を 3.1.0 に更新する
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 利用者に配布するワークフローが、action の 3.1.0 を参照する

    @system-integration @CI-ALL-MIGRATION-008-002
    Scenario: 3.0.0 の pecot-actions を minor でリリースすると、action の 3.0.0-next.1 への参照を変更しない
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And 別のワークフローが、action の 3.0.0-next.1 を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 別のワークフローが、action の 3.0.0-next.1 を参照したままになる

    @system-integration @CI-ALL-MIGRATION-008-003
    Scenario: 4.0.2 の pecot-actions を major でリリースすると、配布するワークフローの action を `packages/pecot-actions/` の 5.0.0 に更新する
      Given pecot-actions のバージョンが、4.0.2 になっている
      And 利用者に配布するワークフローが、`actions/` の action の 4.0.2 を参照している
      And main に、pecot-actions を major に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 利用者に配布するワークフローが、`packages/pecot-actions/` の action の 5.0.0 を参照する

  @CI-ALL-MIGRATION-009
  Rule: 配布物が依存するライブラリをリリースすると、ライブラリに依存する配布物のバージョンも、配布物の version plan が無くても、同じリリースで patch のバージョンに更新する

    @system-integration @CI-ALL-MIGRATION-009-001
    Scenario: text-rules だけの version plan でリリースすると、pecot-visual のバージョンも 7.0.0 から 7.0.1 に更新する
      Given text-rules のバージョンが、0.2.18 になっている
      And pecot-visual のバージョンが、7.0.0 になっている
      And main に、text-rules を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then text-rules のバージョンが、0.2.19 になる
      And pecot-visual のバージョンが、7.0.1 になる

    @system-integration @CI-ALL-MIGRATION-009-002
    Scenario: workflow-core だけの version plan でリリースすると、pecot-actions と pecot-workflow のバージョンも patch で更新する
      Given workflow-core のバージョンが、0.8.0 になっている
      And pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、workflow-core を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then workflow-core のバージョンが、0.8.1 になる
      And pecot-actions のバージョンが、3.0.1 になる
      And pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.0.1 を参照する

    @system-integration @CI-ALL-MIGRATION-009-003
    Scenario: リリースの設定で pecot-actions の順番が workflow-core より前だと、workflow-core のリリースで pecot-actions のバージョンも更新する
      Given リリースの設定で、pecot-actions の順番が workflow-core より前になっている
      And workflow-core のバージョンが、0.8.0 になっている
      And pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、workflow-core を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then workflow-core のバージョンが、0.8.1 になる
      And pecot-actions のバージョンが、3.0.1 になる
      And pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.0.1 を参照する

    @system-integration @CI-ALL-MIGRATION-009-004
    Scenario: pecot-actions だけの version plan でリリースすると、pecot-workflow のバージョンも 17.0.0 から 17.0.1 に更新する
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、pecot-actions を minor に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.1.0 を参照する
