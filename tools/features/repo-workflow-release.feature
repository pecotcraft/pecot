Feature: リリース

  @REPO-WORKFLOW-RELEASE-001
  Rule: release.yml は、開発者が完全な SHA で指定した main の commit からプラグインをリリースし、リリースのコミットを main に反映する

    @system-integration @REPO-WORKFLOW-RELEASE-001-001
    Scenario: main の commit のリリースを開始すると、リリースのコミットが main の先頭になる
      Given main に、リリースする変更がある
      And リリースの途中で、main に commit が追加されない
      When 開発者が、main の commit のリリースを開始する
      Then main の先頭が、リリースのコミットになる
      And リリースのタグが、リリースのコミットを指す
      And リリース用の一時ブランチが削除される

    @system-integration @REPO-WORKFLOW-RELEASE-001-002
    Scenario: commit の SHA を先頭の 7 桁で指定してリリースを開始すると、リリースせずに失敗する
      Given リリースの対象に指定する commit の SHA が、先頭の 7 桁だけになっている
      When 開発者が、指定した commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない

    @system-integration @REPO-WORKFLOW-RELEASE-001-003
    Scenario: リリースのコミットが作成されないと、main を変更せずに正常に終了する
      Given リリース用の一時ブランチに、リリースのコミットが無い
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が正常に終了する
      And リリースのコミットが無いことを示すメッセージが表示される
      And main の内容が変わらない
      And リリース用の一時ブランチが削除される

    @system @REPO-WORKFLOW-RELEASE-001-004
    Scenario: リリースの途中で main に commit が追加されないと、マージのコミットを作成せずにリリースのコミットを反映する
      Given リリースのコミットの作成の後に、main に commit が追加されていない
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、マージのコミットを作成せずに、main に反映される
      And 反映と同時に、リリース用の一時ブランチが削除される
      And main に反映した commit が表示される

  @REPO-WORKFLOW-RELEASE-002
  Rule: release.yml の dry-run は、リリースの計画だけを作成し、main を変更しない

    @system-integration @REPO-WORKFLOW-RELEASE-002-001
    Scenario: リリースせずにリリースの計画を確認すると、計画を表示し、main を変更しない
      Given main に、リリースする変更がある
      When 開発者が、リリースせずに、リリースの計画を確認する
      Then リリースの計画が表示される
      And main の内容が変わらない
      And リリース用の一時ブランチが作成されない

  @REPO-WORKFLOW-RELEASE-003
  Rule: release.yml は、もしリリースが途中で失敗したなら、push 済みのリリースのコミットを削除せずに、失敗として終了する

    @system-integration @REPO-WORKFLOW-RELEASE-003-001
    Scenario: main に追加された変更とリリースのコミットがコンフリクトすると、main を変更せずに失敗する
      Given main に追加された変更とリリースのコミットが、同じファイルを別の内容に変更している
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And リリースのコミットを main に反映できない理由が表示される
      And main の内容が変わらない
      And リリースのコミットが、リモートのリポジトリの一時ブランチに残る

    @system-integration @REPO-WORKFLOW-RELEASE-003-002
    Scenario: 反映のたびに、main に commit が追加されると、反映を 5 回試行して失敗する
      Given リリースのコミットを反映する直前に、毎回 main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And main への反映が 5 回試行される
      And リリースのコミットが、リモートのリポジトリの一時ブランチに残る

    @system-integration @REPO-WORKFLOW-RELEASE-003-003
    Scenario: リモートのリポジトリが main への反映を拒否すると、反映を再試行せずに失敗する
      Given リモートのリポジトリが、main への反映を拒否する
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And main への反映が再試行されない
      And main の内容が変わらない
      And リリースのコミットが、リモートのリポジトリの一時ブランチに残る

    @system-integration @REPO-WORKFLOW-RELEASE-003-004
    Scenario: リリースのコミットを一時ブランチへ追加した後にエラーが発生すると、リリースのコミットを main に反映してから失敗する
      Given リリースのコミットを一時ブランチへ追加した後に、リリースの処理でエラーが発生する
      When 開発者が、main の commit のリリースを開始する
      Then リリースのコミットが、main に反映される
      And リリースの処理が失敗する

    @system-integration @REPO-WORKFLOW-RELEASE-003-005
    Scenario: リリースのコミットを一時ブランチへ追加する前にエラーが発生すると、main を変更せずに失敗する
      Given リリースのコミットを一時ブランチへ追加する前に、リリースの処理でエラーが発生する
      When 開発者が、main の commit のリリースを開始する
      Then リリースの処理が失敗する
      And main の内容が変わらない

    @system @REPO-WORKFLOW-RELEASE-003-006
    Scenario: main への push の権限が不足していると、反映を再試行せずに失敗する
      Given GitHub が、権限の不足を理由に、main への反映を拒否する
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And main への反映が 1 回だけ試行される
      And 権限の不足のエラーが表示される
      And リリース用の一時ブランチの削除が試行されない

    @system-integration @github @REPO-WORKFLOW-RELEASE-003-007
    Scenario: 読み取りの権限だけで GitHub の main への反映を開始すると、反映を再試行せずに失敗する
      Given GitHub に、リリースのコミットの一時ブランチがある
      And リリースの処理の権限が、リポジトリの読み取りだけになっている
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースの処理が失敗する
      And GitHub の権限の不足のエラーが表示される
      And main への反映が再試行されない
      And GitHub の main の内容が変わらない
      And リリースのコミットが、GitHub の一時ブランチに残る

  @REPO-WORKFLOW-RELEASE-004
  Rule: release.yml の dry-run は、再実行の残った @eval のシナリオを単位ごとに分けて job summary へ出し、リリースは止めない

    @system-integration @REPO-WORKFLOW-RELEASE-004-001
    Scenario: 記録の無い @system のシナリオと変更された @eval のシナリオがあると、@eval のシナリオだけを表示する
      Given pecot-workflow に、実行の記録の無い @system のシナリオがある
      And pecot-workflow に、実行の記録の後にスキルが変更された @eval のシナリオがある
      When 開発者が、リリースの計画の概要を確認する
      Then 再実行の残ったシナリオとして、pecot-workflow の @eval のシナリオだけが、場所と理由と一緒に表示される
      And 保存されたリリースの計画に、表示と同じシナリオがある
      And リリースの計画の作成が正常に終了する

    @system-integration @REPO-WORKFLOW-RELEASE-004-002
    Scenario: 再実行の残ったシナリオが pecot-tools に無いと、「なし」を表示する
      Given pecot-tools のすべての @system のシナリオに、実行の記録がある
      And pecot-tools のファイルが、実行の記録の後に変更されていない
      When 開発者が、リリースの計画の概要を確認する
      Then pecot-tools の再実行の残ったシナリオとして、「なし」が表示される

    @system-integration @REPO-WORKFLOW-RELEASE-004-003
    Scenario: 実行の記録を読み取れないと、理由を表示し、リリースの計画の作成を正常に終了する
      Given pecot-workflow の実行の記録が、読み取れない形式になっている
      When 開発者が、リリースの計画の概要を確認する
      Then 再実行の残ったシナリオを確認できなかったことが表示される
      And 確認できなかった理由が、1 行で表示される
      And リリースの計画の作成が正常に終了する

    @system-integration @REPO-WORKFLOW-RELEASE-004-004
    Scenario: 現在のスキルと一致する記録の後に一致しない記録があると、再実行の残ったシナリオに含めない
      Given w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある
      And 10 時の実行の記録が、現在のスキルと一致する
      And 11 時の実行の記録が、現在のスキルと一致しない
      When 開発者が、リリースの計画の概要を確認する
      Then 再実行の残ったシナリオに、w-pr の @eval のシナリオが含まれない

  @REPO-WORKFLOW-RELEASE-005
  Rule: リリースは、Scenario ごとに、1 つを除いて記録を削除する

    @system-integration @REPO-WORKFLOW-RELEASE-005-001
    Scenario: 2 つの実行の記録のうち 1 つが現在のスキルと一致すると、一致する記録だけを残す
      Given w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある
      And 10 時の実行の記録が、現在のスキルと一致する
      And 11 時の実行の記録が、現在のスキルと一致しない
      When 開発者が、pecot-workflow のリリースを開始する
      Then リリースのコミットに、10 時の実行の記録だけが残る

    @system-integration @REPO-WORKFLOW-RELEASE-005-002
    Scenario: どの実行の記録も現在のスキルと一致しないと、最後に実行した記録だけを残す
      Given w-pr の @eval のシナリオに、10 時の実行の記録と 11 時の実行の記録がある
      And 10 時の実行の記録が、現在のスキルと一致しない
      And 11 時の実行の記録が、現在のスキルと一致しない
      And 10 時の実行の記録が、11 時の実行の記録より後に、main に追加されている
      When 開発者が、pecot-workflow のリリースを開始する
      Then リリースのコミットに、11 時の実行の記録だけが残る

  @REPO-WORKFLOW-RELEASE-006
  Rule: release.yml は、本番の実行の間、もし main のシステム統合テストの最新の結果が失敗なら、リリースを開始せずに失敗として終了する

    @system-integration @REPO-WORKFLOW-RELEASE-006-001
    Scenario: システム統合テストの最新の実行が失敗していると、リリースを開始せずに失敗する
      Given main の先頭の commit で、システム統合テストの最新の実行が失敗している
      When 開発者が、main の commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない
      And 失敗したシステム統合テストの実行の URL が表示される

    @system-integration @github @REPO-WORKFLOW-RELEASE-006-002
    Scenario: GitHub に失敗したシステム統合テストの実行があると、その実行の URL を表示して失敗する
      Given GitHub の main で、システム統合テストの最新の実行が失敗している
      When GitHub が、システム統合テストの結果の確認を開始する
      Then リリースの処理が失敗する
      And 失敗した GitHub の実行の URL が表示される

  @REPO-WORKFLOW-RELEASE-007
  Rule: release.yml は、本番の実行の間、もし対象の commit のシステム統合テストが終了していないなら、リリースを開始せずに失敗として終了する

    @system-integration @REPO-WORKFLOW-RELEASE-007-001
    Scenario: 対象の commit のシステム統合テストが実行中だと、リリースを開始せずに失敗する
      Given main の先頭の commit のシステム統合テストが、実行中になっている
      And 1 つ前の commit のシステム統合テストが、成功している
      When 開発者が、main の commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない
      And 対象の commit のシステム統合テストが終了していないことが表示される

  @REPO-WORKFLOW-RELEASE-008
  Rule: release.yml は、もし指定された commit が main に無いなら、リリースせずに失敗として終了する

    @system-integration @REPO-WORKFLOW-RELEASE-008-001
    Scenario: main に無い commit のリリースを開始すると、リリースせずに失敗する
      Given リリースの対象に指定する commit が、main に無い
      When 開発者が、指定した commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない

  @REPO-WORKFLOW-RELEASE-009
  Rule: release.yml は、リリースのコミットを main に反映すると、同時に追加されたほかの変更を上書きしない

    @system-integration @REPO-WORKFLOW-RELEASE-009-001
    Scenario: リリースのコミットの作成の後に、main に commit が追加されると、追加された commit を残してリリースのコミットを反映する
      Given リリースのコミットの作成の後に、main に commit が追加された
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @REPO-WORKFLOW-RELEASE-009-002
    Scenario: 反映の直前に、main に commit が追加されると、追加された commit を残して反映をやり直す
      Given リリースのコミットを反映する直前に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @REPO-WORKFLOW-RELEASE-009-003
    Scenario: 反映の受け付けの間に、main に commit が追加されると、追加された commit を残して反映をやり直す
      Given リモートのリポジトリが反映を受け付けている間に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system @REPO-WORKFLOW-RELEASE-009-004
    Scenario: 反映の直前に、main に commit が 2 回連続して追加されると、3 回目の試行で反映する
      Given リリースのコミットの 1 回目と 2 回目の反映の直前に、main に commit が追加される
      And リリースのコミットの 3 回目の反映の直前に、main に commit が追加されない
      When GitHub が、リリースのコミットの main への反映を開始する
      Then 反映が拒否されるたびに、リリースのコミットが main の最新の commit とマージされる
      And 3 回目の試行で、リリースのコミットが main に反映される

    @system @REPO-WORKFLOW-RELEASE-009-005
    Scenario: main のほかの更新の途中で反映が拒否されると、追加された commit を残して反映をやり直す
      Given main のほかの更新の途中で、リリースのコミットの反映が拒否される
      And 反映の拒否の後に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

  @REPO-WORKFLOW-RELEASE-010
  Rule: リリースは、プラグインの `plugin.json` と、ライブラリと pecot-actions の `package.json` のバージョンを、リリースしたバージョンに更新する

    @system-integration @REPO-WORKFLOW-RELEASE-010-001
    Scenario: 0.5.1 の pecot-coordinator を minor でリリースすると、`plugin.json` のバージョンを 0.6.0 に更新する
      Given pecot-coordinator の `plugin.json` のバージョンが、0.5.1 になっている
      And main に、pecot-coordinator を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then pecot-coordinator の `plugin.json` のバージョンが、0.6.0 になる
      And pecot-coordinator の `plugin.json` のほかの項目が変わらない

    @system-integration @REPO-WORKFLOW-RELEASE-010-002
    Scenario: 0.2.18 の text-rules を patch でリリースすると、`package.json` のバージョンを 0.2.19 に更新する
      Given text-rules の `package.json` のバージョンが、0.2.18 になっている
      And main に、text-rules を patch に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then text-rules の `package.json` のバージョンが、0.2.19 になる
      And text-rules の `package.json` のほかの項目が変わらない

  @REPO-WORKFLOW-RELEASE-011
  Rule: pecot-actions をリリースすると、利用者に配布するワークフローが参照する action のバージョンが、リリースしたバージョンになる

    @system-integration @REPO-WORKFLOW-RELEASE-011-001
    Scenario: 3.0.0 の pecot-actions を minor でリリースすると、利用者に配布するワークフローが参照する action を 3.1.0 に更新する
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 利用者に配布するワークフローが、action の 3.1.0 を参照する

    @system-integration @REPO-WORKFLOW-RELEASE-011-002
    Scenario: 3.0.0 の pecot-actions を minor でリリースすると、action の 3.0.0-next.1 への参照を変更しない
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And 別のワークフローが、action の 3.0.0-next.1 を参照している
      And main に、pecot-actions を minor に指定した version plan がある
      When 開発者が、本番のリリースを開始する
      Then 別のワークフローが、action の 3.0.0-next.1 を参照したままになる

  @REPO-WORKFLOW-RELEASE-012
  Rule: 配布物が依存するライブラリをリリースすると、ライブラリに依存する配布物のバージョンも、配布物の version plan が無くても、同じリリースで patch のバージョンに更新する

    @system-integration @REPO-WORKFLOW-RELEASE-012-001
    Scenario: text-rules だけの version plan でリリースすると、pecot-visual のバージョンも 7.0.0 から 7.0.1 に更新する
      Given text-rules のバージョンが、0.2.18 になっている
      And pecot-visual のバージョンが、7.0.0 になっている
      And main に、text-rules を patch に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then text-rules のバージョンが、0.2.19 になる
      And pecot-visual のバージョンが、7.0.1 になる

    @system-integration @REPO-WORKFLOW-RELEASE-012-002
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

    @system-integration @REPO-WORKFLOW-RELEASE-012-003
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

    @system-integration @REPO-WORKFLOW-RELEASE-012-004
    Scenario: pecot-actions だけの version plan でリリースすると、pecot-workflow のバージョンも 17.0.0 から 17.0.1 に更新する
      Given pecot-actions のバージョンが、3.0.0 になっている
      And 利用者に配布するワークフローが、action の 3.0.0 を参照している
      And pecot-workflow のバージョンが、17.0.0 になっている
      And main に、pecot-actions を minor に指定した version plan だけがある
      When 開発者が、本番のリリースを開始する
      Then pecot-workflow のバージョンが、17.0.1 になる
      And 利用者に配布するワークフローが、action の 3.1.0 を参照する

  @REPO-WORKFLOW-RELEASE-013
  Rule: `attach-mcp-tgz.yml` は、リリースのタグを指定されると、そのタグの commit から作成した npm パッケージを、タグの Release に添付する

    @system-integration @REPO-WORKFLOW-RELEASE-013-001
    Scenario: npm パッケージが無い pecot-tools 1.2.3 の Release への添付を開始すると、リリースの時点の npm パッケージを添付する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      And main に、pecot-tools 1.2.3 のリリースより後の、npm パッケージの README の変更がある
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And 添付された npm パッケージの README が、リリースの時点の README と一致する

  @REPO-WORKFLOW-RELEASE-014
  Rule: `attach-mcp-tgz.yml` は、npm パッケージを Release に添付すると、同じタグを指定して `publish-npm.yml` を起動する

    @system @REPO-WORKFLOW-RELEASE-014-001
    Scenario: pecot-tools 1.2.3 の Release に npm パッケージを添付すると、リリースと同じタグを指定して `publish-npm.yml` を起動する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then リリースと同じタグを指定して、`publish-npm.yml` が起動される

    @system-integration @github @REPO-WORKFLOW-RELEASE-014-002
    Scenario: GitHub のリポジトリの Release に npm パッケージを添付すると、GitHub で `publish-npm.yml` の実行を開始する
      Given pecot-tools 1.2.3 の Release に、npm パッケージが添付されていない
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And リリースと同じタグを指定して、`publish-npm.yml` が起動される

  @REPO-WORKFLOW-RELEASE-015
  Rule: `attach-mcp-tgz.yml` は、もし指定されたタグが MCP サーバのリリースのタグと異なるなら、npm パッケージを添付せずに失敗する

    @system @REPO-WORKFLOW-RELEASE-015-001
    Scenario: MCP サーバの無い pecot-coordinator 1.2.3 の Release への添付を開始すると、指定できるタグの形式を表示して失敗する
      Given pecot-coordinator 1.2.3 の Release がある
      When 開発者が、pecot-coordinator 1.2.3 の Release への npm パッケージの添付を開始する
      Then npm パッケージの添付が失敗する
      And MCP サーバのあるプラグインのタグの形式が表示される
      And Release に npm パッケージが添付されない

    @system @REPO-WORKFLOW-RELEASE-015-002
    Scenario: pecot-tools 1.2.3 のタグの commit でバージョンが 1.2.2 だと、バージョンの不一致を表示して失敗する
      Given pecot-tools 1.2.3 のタグの commit で、pecot-tools のバージョンが 1.2.2 になっている
      When 開発者が、pecot-tools 1.2.3 の Release への npm パッケージの添付を開始する
      Then npm パッケージの添付が失敗する
      And タグと pecot-tools のバージョンの不一致が表示される
      And Release に npm パッケージが添付されない

  @REPO-WORKFLOW-RELEASE-016
  Rule: リリースの処理は、リリースしたバージョンの MCP サーバだけを、npm に公開する

    @system-integration @github @REPO-WORKFLOW-RELEASE-016-001
    Scenario: GitHub のリポジトリに pecot-tools 1.2.3 の Release があると、npm パッケージを添付し、npm への公開を開始する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system-integration @REPO-WORKFLOW-RELEASE-016-002
    Scenario: pecot-tools 1.2.3 のリリースのタグが無いと、npm パッケージを公開せずに正常に終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools のリリースのタグが無い
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And npm パッケージが公開されない

    @system-integration @github @REPO-WORKFLOW-RELEASE-016-003
    Scenario: GitHub のリポジトリに pecot-tools 1.2.3 の Release が無いと、npm パッケージを公開せずに失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release が無い
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And Release を確認できない理由が表示される
      And npm パッケージが公開されない

    @system-integration @REPO-WORKFLOW-RELEASE-016-004
    Scenario: リリースの前に公開の内容を確認すると、npm パッケージの中身と公開のコマンドを表示し、公開しない
      Given pecot-tools のリリースのタグが無い
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージのファイル名が表示される
      And npm パッケージの中身のファイルの一覧が表示される
      And Release への添付と npm への公開を開始するコマンドが表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-016-005
    Scenario: pecot-workflow 1.2.3 のリリースのタグだけがあると、pecot-tools の npm パッケージを公開せずに正常に終了する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-workflow 1.2.3 のリリースのタグだけがある
      When GitHub が、pecot-tools の npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And pecot-tools 1.2.3 のリリースのタグが無いことを示すメッセージが表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-016-006
    Scenario: pecot-tools 1.2.3 の Release に 1.2.2 の npm パッケージが添付されていると、公開せずに失敗する
      Given pecot-tools 1.2.3 の Release に、1.2.2 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm への公開が失敗する
      And npm パッケージとリリースのバージョンの不一致が表示される
      And npm に、pecot-tools 1.2.3 が公開されない

    @system @REPO-WORKFLOW-RELEASE-016-007
    Scenario: pecot-tools 1.2.3 の Release があると、作成した npm パッケージを添付し、npm への公開を開始する
      Given pecot-tools 1.2.3 の Release がある
      And npm パッケージのファイルが作成される
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-tools 1.2.3 の npm パッケージが添付される
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system @REPO-WORKFLOW-RELEASE-016-008
    Scenario: pecot-tools 1.2.3 の Release が無いと、Release を確認できない理由を表示し、公開せずに失敗する
      Given pecot-tools 1.2.3 の Release が無い
      And npm パッケージのファイルが作成される
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And Release を確認できない理由が表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-016-009
    Scenario: npm パッケージのファイルが作成されないと、添付せずに失敗する
      Given npm パッケージの作成が、正常に終了する
      And npm パッケージのファイルが作成されない
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And npm パッケージのファイルが作成されなかったことを示すメッセージが表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-016-010
    Scenario: pecot-workflow 1.2.3 のリリースのタグがあると、workflow-core を含む npm パッケージを添付し、npm への公開を開始する
      Given pecot-workflow 1.2.3 のリリースのタグがある
      And pecot-workflow 1.2.3 の Release がある
      And pecot-workflow のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-workflow 1.2.3 の npm パッケージが添付される
      And 添付された npm パッケージに、build した MCP サーバが含まれる
      And 添付された npm パッケージに、build した workflow-core が含まれる
      And pecot-workflow 1.2.3 の npm への公開が開始される

    @system @REPO-WORKFLOW-RELEASE-016-011
    Scenario: pecot-visual 1.2.3 のリリースのタグがあると、pecot-visual の npm パッケージを添付し、npm への公開を開始する
      Given pecot-visual 1.2.3 のリリースのタグがある
      And pecot-visual 1.2.3 の Release がある
      And pecot-visual のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release に、pecot-visual 1.2.3 の npm パッケージが添付される
      And pecot-visual 1.2.3 の npm への公開が開始される

  @REPO-WORKFLOW-RELEASE-017
  Rule: リリースの処理は、git にコミットしていない変更を含む npm パッケージを公開しない

    @system-integration @REPO-WORKFLOW-RELEASE-017-001
    Scenario: pecot-tools にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-017-002
    Scenario: git に追加していないファイルが pecot-tools にあると、ファイルのパスを表示して失敗する
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools に、git に追加していないファイルがある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And git に追加していないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-017-003
    Scenario: pecot-workflow が同梱する workflow-core にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-workflow 1.2.3 のリリースのタグがある
      And pecot-workflow が同梱する workflow-core に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

    @system @REPO-WORKFLOW-RELEASE-017-004
    Scenario: pecot-visual が同梱する text-rules にコミットしていない変更があると、ファイルのパスを表示して失敗する
      Given pecot-visual 1.2.3 のリリースのタグがある
      And pecot-visual が同梱する text-rules に、コミットしていない変更がある
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And コミットしていないファイルのパスが表示される
      And npm パッケージが公開されない

  @REPO-WORKFLOW-RELEASE-018
  Rule: リリースの処理は、途中で失敗しても、同じバージョンで再実行できる

    @system-integration @github @REPO-WORKFLOW-RELEASE-018-001
    Scenario: 前の実行が npm パッケージを添付した Release への添付を開始すると、npm パッケージを置き換える
      Given pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release に、前の実行の npm パッケージが添付されている
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が正常に終了する
      And 前の実行の npm パッケージが、新しい npm パッケージに置き換えられる
      And pecot-tools 1.2.3 の npm への公開が開始される

    @system @REPO-WORKFLOW-RELEASE-018-002
    Scenario: 公開済みの pecot-tools 1.2.3 の公開をもう一度開始すると、公開済みであることを表示して正常に終了する
      Given npm に、pecot-tools 1.2.3 が公開されている
      When 開発者が、pecot-tools 1.2.3 の npm への公開をもう一度開始する
      Then npm への公開が正常に終了する
      And 公開済みのバージョンであることが表示される
      And npm の pecot-tools 1.2.3 が変わらない

  @REPO-WORKFLOW-RELEASE-019
  Rule: リリースしたプラグインは、プラグインと同じバージョンの MCP サーバの npm パッケージを起動する

    @system-integration @REPO-WORKFLOW-RELEASE-019-001
    Scenario: pecot-tools 1.2.3 を patch で更新するリリースを開始すると、プラグインと npm パッケージのバージョンが 1.2.4 になる
      Given pecot-tools のバージョンが、1.2.3 になっている
      And main に、pecot-tools のバージョンを patch で更新する version plan がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then pecot-tools のバージョンが、1.2.4 になる
      And pecot-tools が起動する npm パッケージのバージョンが、1.2.4 になる

  @REPO-WORKFLOW-RELEASE-020
  Rule: リリースの処理は、もし Release の確認か依存の照合に失敗したなら、`attach-mcp-tgz.yml` の起動を案内する

    @system @REPO-WORKFLOW-RELEASE-020-001
    Scenario: pecot-tools 1.2.3 の Release が無いと、Release の作成の後に `attach-mcp-tgz.yml` を起動することを案内する
      Given pecot-tools 1.2.3 の Release が無い
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then Release を作成した後に `attach-mcp-tgz.yml` を起動する案内が表示される

    @system @REPO-WORKFLOW-RELEASE-020-002
    Scenario: 脆弱性を確認した依存と npm パッケージの依存が異なると、`attach-mcp-tgz.yml` の起動を案内する
      Given 脆弱性の確認の後に、pecot-tools の依存の新しいバージョンが npm に公開された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then `attach-mcp-tgz.yml` を起動する案内が表示される

  @REPO-WORKFLOW-RELEASE-021
  Rule: MCP サーバの npm パッケージは、プラグインのすべてのツールを公開する

    @system-integration @REPO-WORKFLOW-RELEASE-021-001
    Scenario Outline: クライアントが <plugin> のツールの一覧を取得すると、インタフェース定義書のすべてのツールを返す
      Given リリースの処理で作成した <plugin> の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、<plugin> の MCP サーバからツールの一覧を取得する
      Then <plugin> のインタフェース定義書と同じ名前のツールが返る

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |

  @REPO-WORKFLOW-RELEASE-022
  Rule: MCP サーバの npm パッケージは、リポジトリのファイルを使用せずに、`npm install` だけで起動する

    @system-integration @REPO-WORKFLOW-RELEASE-022-001
    Scenario: MCP サーバの build の結果が無い状態で npm パッケージを作成しても、インストールした MCP サーバが起動する
      Given pecot-tools に、MCP サーバの build の結果が無い
      And その状態から作成した pecot-tools の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、pecot-tools の MCP サーバに接続する
      Then pecot-tools の MCP サーバが応答する

  @REPO-WORKFLOW-RELEASE-023
  Rule: MCP サーバの npm パッケージは、公開の時点で解決した依存のバージョンを、利用者の環境にインストールする

    @system-integration @REPO-WORKFLOW-RELEASE-023-001
    Scenario: npm パッケージの公開の後に依存の新しいバージョンが公開されると、公開の時点のバージョンの依存をインストールする
      Given リリースの処理で作成した pecot-tools の npm パッケージがある
      And npm パッケージの公開の後に、依存するパッケージの新しいバージョンが npm に公開された
      When 利用者が、pecot-tools の npm パッケージをインストールする
      Then 公開の時点のバージョンの依存がインストールされる

  @REPO-WORKFLOW-RELEASE-024
  Rule: pecot-visual の npm パッケージは、バージョンが一致するプラグインのスキルを提供する

    @system-integration @REPO-WORKFLOW-RELEASE-024-001
    Scenario: クライアントがスキルのファイルを読み取ると、npm パッケージを作成した commit のスキルを返す
      Given リリースの処理で作成した pecot-visual の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、スキルのすべてのファイルを読み取る
      Then npm パッケージを作成した commit のスキルと同じ内容が返る

  @REPO-WORKFLOW-RELEASE-025
  Rule: MCP サーバのリリースの処理は、もし依存に OS か CPU を限定するパッケージがあるなら、npm パッケージを公開せずに、失敗として終了する

    @system-integration @REPO-WORKFLOW-RELEASE-025-001
    Scenario: macOS だけで動作する fsevents が依存に含まれると、npm パッケージを公開せずに失敗する
      Given pecot-tools の依存に、macOS だけで動作する fsevents が含まれている
      And pecot-tools のリリースのタグがある
      And pecot-tools の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、正常に終了している
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And OS か CPU を限定する依存として、fsevents が表示される
      And npm パッケージが公開されない

  @REPO-WORKFLOW-RELEASE-026
  Rule: pecot-workflow の npm パッケージは、バージョンが一致するプラグインのテンプレートを提供する

    @system-integration @REPO-WORKFLOW-RELEASE-026-001
    Scenario: クライアントが計画のコメントのテンプレートを読み取ると、npm パッケージを作成した commit のテンプレートを返す
      Given リリースの処理で作成した pecot-workflow の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、計画のコメントのテンプレートを読み取る
      Then npm パッケージを作成した commit のテンプレートと同じ内容が返る

  @REPO-WORKFLOW-RELEASE-027
  Rule: pecot-visual の npm パッケージは、利用者のリポジトリの devEngines に pnpm の指定がある間、プラグインに登録した npx で実行されると、MCP サーバを起動する

    @system-integration @REPO-WORKFLOW-RELEASE-027-001
    Scenario: devEngines に pnpm を指定したリポジトリで初めて接続すると、MCP サーバが応答する
      Given 利用者のリポジトリの devEngines に、pnpm が指定されている
      And リリースの処理で作成した pecot-visual の npm パッケージがある
      When Claude Code が、そのリポジトリで pecot-visual の MCP サーバに接続する
      Then pecot-visual の MCP サーバが応答する

    @system-integration @REPO-WORKFLOW-RELEASE-027-002
    Scenario: devEngines に pnpm を指定したリポジトリでもう一度接続すると、2 回目も MCP サーバが応答する
      Given 利用者のリポジトリの devEngines に、pnpm が指定されている
      And リリースの処理で作成した pecot-visual の npm パッケージがある
      And Claude Code が、そのリポジトリで pecot-visual の MCP サーバに 1 回接続した
      When Claude Code が、そのリポジトリで pecot-visual の MCP サーバに接続する
      Then pecot-visual の MCP サーバが応答する

  @REPO-WORKFLOW-RELEASE-028
  Rule: MCP サーバの npm パッケージは、利用者に配布しない MCP サーバのソースコード・ソースマップ・証明書を含まない

    @system-integration @REPO-WORKFLOW-RELEASE-028-001
    Scenario: pecot-tools の公開の内容を確認すると、npm パッケージの中身に、利用者に配布しないファイルが無い
      Given pecot-tools のリリースのタグが無い
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージの中身に、MCP サーバのソースコードが無い
      And npm パッケージの中身に、ソースマップが無い
      And npm パッケージの中身に、証明書が無い

    @system @REPO-WORKFLOW-RELEASE-028-002
    Scenario: build がソースマップを出力すると、ソースマップを除いて npm パッケージを作成する
      Given pecot-tools の build が、MCP サーバの実行ファイルとソースマップを出力する
      And pecot-tools の開発版の脆弱性の確認が、正常に終了している
      When 開発者が、npm パッケージを公開せずに、公開の内容を確認する
      Then npm パッケージの中身に、MCP サーバの実行ファイルがある
      And npm パッケージの中身に、ソースマップが無い

  @REPO-WORKFLOW-RELEASE-029
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒に利用者の環境へインストールされるパッケージに、重大度が high 以上の脆弱性があるなら、中止される

    @system-integration @REPO-WORKFLOW-RELEASE-029-001
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、リリースを中止する
      Given main に、pecot-tools と pecot-coordinator の version plan がある
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される
      And pecot-tools のリリースのコミットとタグが作成されない
      And pecot-coordinator のリリースのコミットとタグが作成されない

    @system-integration @REPO-WORKFLOW-RELEASE-029-002
    Scenario: pecot-workflow と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、リリースを中止する
      Given main に、pecot-workflow の version plan がある
      And pecot-workflow と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される
      And pecot-workflow のリリースのコミットとタグが作成されない

    @system-integration @REPO-WORKFLOW-RELEASE-029-003
    Scenario: pecot-tools と一緒に利用者の環境へインストールされるパッケージに重大度が moderate の脆弱性だけがあると、リリースを続行する
      Given main に、pecot-tools の version plan がある
      And pecot-tools と一緒に利用者の環境へインストールされるパッケージに、重大度が moderate の脆弱性だけがある
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが続行される
      And 重大度が moderate の脆弱性のあるパッケージの件数が表示される

    @system-integration @REPO-WORKFLOW-RELEASE-029-004
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が high の脆弱性があると、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And pecot-visual と一緒に利用者の環境へインストールされるパッケージに、重大度が high の脆弱性がある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される

    @system-integration @REPO-WORKFLOW-RELEASE-029-005
    Scenario: pecot-visual と一緒に利用者の環境へインストールされるパッケージに重大度が moderate の脆弱性だけがあると、脆弱性の確認が正常に終了する
      Given main に、pecot-visual の version plan がある
      And pecot-visual と一緒に利用者の環境へインストールされるパッケージに、重大度が moderate の脆弱性だけがある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 重大度が moderate の脆弱性のあるパッケージの件数が表示される

    @system @REPO-WORKFLOW-RELEASE-029-006
    Scenario: pecot-visual が実行時に利用者の環境へインストールする vite に重大度が high の脆弱性があると、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And pecot-visual が実行時に利用者の環境へインストールする vite に、重大度が high の脆弱性がある
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 脆弱性のあるパッケージの名前が表示される
      And 脆弱性の ID が表示される

  @REPO-WORKFLOW-RELEASE-030
  Rule: MCP サーバのリリースは、開発者が例外のリストに登録した脆弱性を、中止の条件に含めない

    @system-integration @REPO-WORKFLOW-RELEASE-030-001
    Scenario: 重大度が high の脆弱性が例外のリストに登録されていると、脆弱性の確認が正常に終了する
      Given main に、pecot-visual の version plan がある
      And pecot-visual が実行時に利用者の環境へインストールする picomatch に、重大度が high の脆弱性がある
      And ほかのパッケージに、重大度が high 以上の脆弱性が無い
      And 例外のリストに、picomatch の脆弱性が登録されている
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が正常に終了する
      And 例外として除外した脆弱性が表示される

  @REPO-WORKFLOW-RELEASE-031
  Rule: MCP サーバのリリースは、もし npm パッケージと一緒にインストールされるパッケージの脆弱性の情報を npm のレジストリから取得できないなら、中止される

    @system-integration @REPO-WORKFLOW-RELEASE-031-001
    Scenario: pecot-tools のリリースで脆弱性の情報を取得できないと、リリースを中止する
      Given main に、pecot-tools の version plan がある
      And 脆弱性の情報を取得する npm のレジストリへの接続が、拒否される
      When 開発者が、version plan のあるプラグインのリリースを開始する
      Then リリースが中止される
      And 「監査未実施のため中止」が表示される
      And pecot-tools のリリースのコミットとタグが作成されない

    @system-integration @REPO-WORKFLOW-RELEASE-031-002
    Scenario: pecot-visual のリリースで npm のレジストリに接続できないと、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And 脆弱性の情報を取得する npm のレジストリへの接続が、拒否される
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

    @system-integration @REPO-WORKFLOW-RELEASE-031-003
    Scenario: npm のレジストリが脆弱性の情報を提供していないと、脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And npm のレジストリが、どのパッケージの脆弱性も返さない
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

    @system @REPO-WORKFLOW-RELEASE-031-004
    Scenario: npm による脆弱性の確認が接続のエラーで終了すると、リリースの前の脆弱性の確認が失敗する
      Given main に、pecot-visual の version plan がある
      And npm のレジストリに接続できず、npm による脆弱性の確認がエラーで終了する
      When GitHub が、リリースの前の脆弱性の確認を開始する
      Then 脆弱性の確認が失敗する
      And 「監査未実施のため中止」が表示される

  @REPO-WORKFLOW-RELEASE-032
  Rule: MCP サーバのリリースの処理は、もし npm パッケージと一緒にインストールされるパッケージのバージョンが脆弱性の確認の後で変わっているなら、npm パッケージを公開しない

    @system-integration @REPO-WORKFLOW-RELEASE-032-001
    Scenario Outline: <plugin> の脆弱性の確認の後に依存のバージョンが変わると、npm パッケージを公開せずに失敗する
      Given <plugin> のバージョンが、1.2.3 になっている
      And <plugin> 1.2.3 のリリースのタグがある
      And <plugin> 1.2.3 の Release がある
      And <plugin> のリリースの前の脆弱性の確認が、正常に終了している
      And 脆弱性の確認の後に、一緒にインストールされるパッケージのバージョンが更新された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And 確認した依存と npm パッケージの依存の不一致が表示される
      And npm パッケージが公開されない

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |

    @system @REPO-WORKFLOW-RELEASE-032-002
    Scenario: 脆弱性の確認の後に zod の新しいバージョンが公開されると、npm パッケージを公開せずに失敗する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And pecot-tools 1.2.3 のリリースのタグがある
      And pecot-tools 1.2.3 の Release がある
      And pecot-tools のリリースの前の脆弱性の確認が、zod 4.6.7 で正常に終了している
      And 脆弱性の確認の後に、zod 4.6.8 が npm に公開された
      When GitHub が、リリースの npm パッケージの添付を開始する
      Then リリースの処理が失敗する
      And 確認した依存と npm パッケージの依存の不一致が表示される
      And npm パッケージが公開されない

  @REPO-WORKFLOW-RELEASE-033
  Rule: MCP サーバの npm パッケージは、このリポジトリの main とリリースのタグから実行した `publish-npm.yml` だけが npm に公開し、利用者は公開元を npm で確認できる

    @system @REPO-WORKFLOW-RELEASE-033-001
    Scenario: 正式版を公開すると、利用者が確認できる公開元の証明を npm に記録する
      Given pecot-tools 1.2.3 の Release に、1.2.3 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm に、pecot-tools 1.2.3 が正式版として公開される
      And npm への公開の処理に、公開元の証明を npm に記録する権限がある
      And npm への公開の処理が、main とリリースのタグだけに許可された環境で実行される

    @system @REPO-WORKFLOW-RELEASE-033-002
    Scenario: リポジトリが非公開になっていると、npm パッケージを公開せずに失敗する
      Given pecot-tools 1.2.3 の Release に、1.2.3 の npm パッケージが添付されている
      And npm に、pecot-tools 1.2.3 が公開されていない
      And リポジトリが、非公開になっている
      When GitHub が、pecot-tools 1.2.3 の npm への公開を開始する
      Then npm への公開が失敗する
      And npm に、pecot-tools 1.2.3 が公開されない
