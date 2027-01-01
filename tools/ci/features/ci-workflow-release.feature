Feature: リリース

  @CI-WORKFLOW-RELEASE-001
  Rule: release.yml は、開発者が完全な SHA で指定した main の commit からプラグインをリリースし、リリースのコミットを main に反映する

    @system-integration @CI-WORKFLOW-RELEASE-001-001
    Scenario: main の commit のリリースを開始すると、リリースのコミットが main の先頭になる
      Given main に、リリースする変更がある
      And リリースの途中で、main に commit が追加されない
      When 開発者が、main の commit のリリースを開始する
      Then main の先頭が、リリースのコミットになる
      And リリースのタグが、リリースのコミットを指す
      And リリース用の一時ブランチが削除される

    @system-integration @CI-WORKFLOW-RELEASE-001-002
    Scenario: commit の SHA を先頭の 7 桁で指定してリリースを開始すると、リリースせずに失敗する
      Given リリースの対象に指定する commit の SHA が、先頭の 7 桁だけになっている
      When 開発者が、指定した commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない

    @system-integration @CI-WORKFLOW-RELEASE-001-003
    Scenario: リリースのコミットが作成されないと、main を変更せずに正常に終了する
      Given リリース用の一時ブランチに、リリースのコミットが無い
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が正常に終了する
      And リリースのコミットが無いことを示すメッセージが表示される
      And main の内容が変わらない
      And リリース用の一時ブランチが削除される

    @system @CI-WORKFLOW-RELEASE-001-004
    Scenario: リリースの途中で main に commit が追加されないと、マージのコミットを作成せずにリリースのコミットを反映する
      Given リリースのコミットの作成の後に、main に commit が追加されていない
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、マージのコミットを作成せずに、main に反映される
      And 反映と同時に、リリース用の一時ブランチが削除される
      And main に反映した commit が表示される

  @CI-WORKFLOW-RELEASE-002
  Rule: release.yml の dry-run は、リリースの計画だけを作成し、main を変更しない

    @system-integration @CI-WORKFLOW-RELEASE-002-001
    Scenario: リリースせずにリリースの計画を確認すると、計画を表示し、main を変更しない
      Given main に、リリースする変更がある
      When 開発者が、リリースせずに、リリースの計画を確認する
      Then リリースの計画が表示される
      And main の内容が変わらない
      And リリース用の一時ブランチが作成されない

  @CI-WORKFLOW-RELEASE-003
  Rule: release.yml は、もしリリースが途中で失敗したなら、push 済みのリリースのコミットを削除せずに、失敗として終了する

    @system-integration @CI-WORKFLOW-RELEASE-003-001
    Scenario: main に追加された変更とリリースのコミットがコンフリクトすると、main を変更せずに失敗する
      Given main に追加された変更とリリースのコミットが、同じファイルを別の内容に変更している
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And リリースのコミットを main に反映できない理由が表示される
      And main の内容が変わらない
      And リリースのコミットが、リモートのリポジトリの一時ブランチに残る

    @system-integration @CI-WORKFLOW-RELEASE-003-002
    Scenario: 反映のたびに、main に commit が追加されると、反映を 5 回試行して失敗する
      Given リリースのコミットを反映する直前に、毎回 main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And main への反映が 5 回試行される
      And リリースのコミットが、リモートのリポジトリの一時ブランチに残る

    @system-integration @CI-WORKFLOW-RELEASE-003-003
    Scenario: リモートのリポジトリが main への反映を拒否すると、反映を再試行せずに失敗する
      Given リモートのリポジトリが、main への反映を拒否する
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And main への反映が再試行されない
      And main の内容が変わらない
      And リリースのコミットが、リモートのリポジトリの一時ブランチに残る

    @system-integration @CI-WORKFLOW-RELEASE-003-004
    Scenario: リリースのコミットを一時ブランチへ追加した後にエラーが発生すると、リリースのコミットを main に反映してから失敗する
      Given リリースのコミットを一時ブランチへ追加した後に、リリースの処理でエラーが発生する
      When 開発者が、main の commit のリリースを開始する
      Then リリースのコミットが、main に反映される
      And リリースの処理が失敗する

    @system-integration @CI-WORKFLOW-RELEASE-003-005
    Scenario: リリースのコミットを一時ブランチへ追加する前にエラーが発生すると、main を変更せずに失敗する
      Given リリースのコミットを一時ブランチへ追加する前に、リリースの処理でエラーが発生する
      When 開発者が、main の commit のリリースを開始する
      Then リリースの処理が失敗する
      And main の内容が変わらない

    @system @CI-WORKFLOW-RELEASE-003-006
    Scenario: main への push の権限が不足していると、反映を再試行せずに失敗する
      Given GitHub が、権限の不足を理由に、main への反映を拒否する
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And main への反映が 1 回だけ試行される
      And 権限の不足のエラーが表示される
      And リリース用の一時ブランチの削除が試行されない

    @system-integration @github @CI-WORKFLOW-RELEASE-003-007
    Scenario: 読み取りの権限だけで GitHub の main への反映を開始すると、反映を再試行せずに失敗する
      Given GitHub に、リリースのコミットの一時ブランチがある
      And リリースの処理の権限が、リポジトリの読み取りだけになっている
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And GitHub の権限の不足のエラーが表示される
      And main への反映が再試行されない
      And GitHub の main の内容が変わらない
      And リリースのコミットが、GitHub の一時ブランチに残る

  @CI-WORKFLOW-RELEASE-004
  Rule: release.yml の dry-run は、再実行の残った @eval のシナリオを単位ごとに分けて job summary へ出し、リリースは止めない

    @system-integration @CI-WORKFLOW-RELEASE-004-001
    Scenario: 記録の無い @system のシナリオと変更された @eval のシナリオがあると、@eval のシナリオだけを表示する
      Given pecot-workflow に、実行の記録の無い @system のシナリオがある
      And pecot-workflow に、実行の記録の後にスキルが変更された @eval のシナリオがある
      When 開発者が、リリースの計画の概要を確認する
      Then 再実行の残ったシナリオとして、pecot-workflow の @eval のシナリオだけが、場所と理由と一緒に表示される
      And 保存されたリリースの計画に、表示と同じシナリオがある
      And リリースの計画の作成が正常に終了する

    @system-integration @CI-WORKFLOW-RELEASE-004-002
    Scenario: 再実行の残ったシナリオが pecot-tools に無いと、「なし」を表示する
      Given pecot-tools のすべての @system のシナリオに、実行の記録がある
      And pecot-tools のファイルが、実行の記録の後に変更されていない
      When 開発者が、リリースの計画の概要を確認する
      Then pecot-tools の再実行の残ったシナリオとして、「なし」が表示される

    @system-integration @CI-WORKFLOW-RELEASE-004-003
    Scenario: 実行の記録を読み取れないと、理由を表示し、リリースの計画の作成を正常に終了する
      Given pecot-workflow の実行の記録が、読み取れない形式になっている
      When 開発者が、リリースの計画の概要を確認する
      Then 再実行の残ったシナリオを確認できなかったことが表示される
      And 確認できなかった理由が、1 行で表示される
      And リリースの計画の作成が正常に終了する

    @system-integration @CI-WORKFLOW-RELEASE-004-004
    Scenario: 現在のスキルと一致する記録の後に一致しない記録があると、再実行の残ったシナリオに含めない
      Given w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある
      And 10 時の実行の記録が、現在のスキルと一致する
      And 11 時の実行の記録が、現在のスキルと一致しない
      When 開発者が、リリースの計画の概要を確認する
      Then 再実行の残ったシナリオに、w-pr の @eval のシナリオが含まれない

  @CI-WORKFLOW-RELEASE-005
  Rule: リリースは、Scenario ごとに、1 つを除いて記録を削除する

    @system-integration @CI-WORKFLOW-RELEASE-005-001
    Scenario: 2 つの実行の記録のうち 1 つが現在のスキルと一致すると、一致する記録だけを残す
      Given w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある
      And 10 時の実行の記録が、現在のスキルと一致する
      And 11 時の実行の記録が、現在のスキルと一致しない
      When 開発者が、pecot-workflow のリリースを開始する
      Then リリースのコミットに、10 時の実行の記録だけが残る

    @system-integration @CI-WORKFLOW-RELEASE-005-002
    Scenario: どの実行の記録も現在のスキルと一致しないと、最後に実行した記録だけを残す
      Given w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある
      And 10 時の実行の記録が、現在のスキルと一致しない
      And 11 時の実行の記録が、現在のスキルと一致しない
      And 10 時の実行の記録が、11 時の実行の記録より後に、main に追加されている
      When 開発者が、pecot-workflow のリリースを開始する
      Then リリースのコミットに、11 時の実行の記録だけが残る

  @CI-WORKFLOW-RELEASE-006
  Rule: release.yml は、本番の実行の間、もし main のシステム統合テストの最新の結果が失敗なら、リリースを開始せずに失敗として終了する

    @system-integration @CI-WORKFLOW-RELEASE-006-001
    Scenario: システム統合テストの最新の実行が失敗していると、リリースを開始せずに失敗する
      Given main の先頭の commit で、システム統合テストの最新の実行が失敗している
      When 開発者が、main の commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない
      And 失敗したシステム統合テストの実行の URL が表示される

    @system-integration @github @CI-WORKFLOW-RELEASE-006-002
    Scenario: GitHub に失敗したシステム統合テストの実行があると、その実行の URL を表示して失敗する
      Given GitHub の main で、システム統合テストの最新の実行が失敗している
      When GitHub が、システム統合テストの結果の確認を開始する
      Then リリースの処理が失敗する
      And 失敗した GitHub の実行の URL が表示される

  @CI-WORKFLOW-RELEASE-007
  Rule: release.yml は、本番の実行の間、もし対象の commit のシステム統合テストが終了していないなら、リリースを開始せずに失敗として終了する

    @system-integration @CI-WORKFLOW-RELEASE-007-001
    Scenario: 対象の commit のシステム統合テストが実行中だと、リリースを開始せずに失敗する
      Given main の先頭の commit のシステム統合テストが、実行中になっている
      And 1 つ前の commit のシステム統合テストが、成功している
      When 開発者が、main の commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない
      And 対象の commit のシステム統合テストが終了していないことが表示される

  @CI-WORKFLOW-RELEASE-008
  Rule: release.yml は、もし指定された commit が main に無いなら、リリースせずに失敗として終了する

    @system-integration @CI-WORKFLOW-RELEASE-008-001
    Scenario: main に無い commit のリリースを開始すると、リリースせずに失敗する
      Given リリースの対象に指定する commit が、main に無い
      When 開発者が、指定した commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない

  @CI-WORKFLOW-RELEASE-009
  Rule: release.yml は、リリースのコミットを main に反映すると、同時に追加されたほかの変更を上書きしない

    @system-integration @CI-WORKFLOW-RELEASE-009-001
    Scenario: リリースのコミットの作成の後に、main に commit が追加されると、追加された commit を残してリリースのコミットを反映する
      Given リリースのコミットの作成の後に、main に commit が追加された
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @CI-WORKFLOW-RELEASE-009-002
    Scenario: 反映の直前に、main に commit が追加されると、追加された commit を残して反映をやり直す
      Given リリースのコミットを反映する直前に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @CI-WORKFLOW-RELEASE-009-003
    Scenario: 反映の受け付けの間に、main に commit が追加されると、追加された commit を残して反映をやり直す
      Given リモートのリポジトリが反映を受け付けている間に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system @CI-WORKFLOW-RELEASE-009-004
    Scenario: 反映の直前に、main に commit が 2 回連続して追加されると、3 回目の試行で反映する
      Given リリースのコミットの 1 回目と 2 回目の反映の直前に、main に commit が追加される
      And リリースのコミットの 3 回目の反映の直前に、main に commit が追加されない
      When GitHub が、リリースのコミットの main への反映を開始する
      Then 反映が拒否されるたびに、リリースのコミットが main の最新の commit とマージされる
      And 3 回目の試行で、リリースのコミットが main に反映される

    @system @CI-WORKFLOW-RELEASE-009-005
    Scenario: main のほかの更新の途中で反映が拒否されると、追加された commit を残して反映をやり直す
      Given main のほかの更新の途中で、リリースのコミットの反映が拒否される
      And 反映の拒否の後に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

  @CI-WORKFLOW-RELEASE-010
  Rule: `attach-mcp-tgz.yml` は、リリースのタグを指定されると、そのタグの commit から作成した npm パッケージを、タグの Release に添付する

    @system-integration @CI-WORKFLOW-RELEASE-010-001
    Scenario: npm パッケージが無い pecot-tools 1.2.3 の Release への添付を開始すると、リリースの時点の npm パッケージを添付する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      And main に、pecot-tools 1.2.3 のリリースより後の、npm パッケージの README の変更がある
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And 添付された npm パッケージの README が、リリースの時点の README と一致する

  @CI-WORKFLOW-RELEASE-011
  Rule: `attach-mcp-tgz.yml` は、npm パッケージを Release に添付すると、同じタグを指定して `publish-npm.yml` を起動する

    @system @CI-WORKFLOW-RELEASE-011-001
    Scenario: pecot-tools 1.2.3 の Release に npm パッケージを添付すると、リリースと同じタグを指定して `publish-npm.yml` を起動する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then リリースと同じタグを指定して、`publish-npm.yml` が起動される

    @system-integration @github @CI-WORKFLOW-RELEASE-011-002
    Scenario: GitHub のリポジトリの Release に npm パッケージを添付すると、GitHub で `publish-npm.yml` の実行を開始する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And リリースと同じタグを指定して、`publish-npm.yml` が起動される

  @CI-WORKFLOW-RELEASE-012
  Rule: `attach-mcp-tgz.yml` は、もし指定されたタグが MCP サーバのリリースのタグと異なるなら、npm パッケージを添付せずに失敗する

    @system @CI-WORKFLOW-RELEASE-012-001
    Scenario: MCP サーバの無い pecot-coordinator 1.2.3 の Release への添付を開始すると、指定できるタグの形式を表示して失敗する
      Given pecot-coordinator 1.2.3 の Release がある
      When 開発者が、pecot-coordinator 1.2.3 の Release への npm パッケージの添付を開始する
      Then npm パッケージの添付が失敗する
      And MCP サーバのあるプラグインのタグの形式が表示される
      And Release に npm パッケージが添付されない

    @system @CI-WORKFLOW-RELEASE-012-002
    Scenario: pecot-tools 1.2.3 のタグの commit でバージョンが 1.2.2 だと、バージョンの不一致を表示して失敗する
      Given pecot-tools 1.2.3 のタグの commit で、pecot-tools のバージョンが 1.2.2 になっている
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then npm パッケージの添付が失敗する
      And タグと pecot-tools のバージョンの不一致が表示される
      And Release に npm パッケージが添付されない

  @CI-WORKFLOW-RELEASE-013
  Rule: MCP サーバの npm パッケージは、プラグインのすべてのツールを公開する

    @system-integration @CI-WORKFLOW-RELEASE-013-001
    Scenario Outline: クライアントが <plugin> のツールの一覧を取得すると、インタフェース定義書のすべてのツールを返す
      Given リリースの処理で作成した <plugin> の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、<plugin> の MCP サーバからツールの一覧を取得する
      Then <plugin> のインタフェース定義書と同じ名前のツールが返る

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |
