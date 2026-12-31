Feature: 外部インタフェース

  @req-ci-external-interface-001
  Rule: main に無い commit を、リリースと、ドキュメントサイトのリリース版・開発版の対象にしない

    @system-integration @scenario-ci-external-interface-001
    Scenario: main に無い commit のリリースを開始すると、リリースせずに失敗する
      Given リリースの対象に指定する commit が、main に無い
      When 開発者が、指定した commit のリリースを開始する
      Then リリースの処理が失敗する
      And リリースが開始されない

    @system-integration @scenario-ci-external-interface-002
    Scenario: main に無い commit の開発版の保管を開始すると、保管しない
      Given 保管用のブランチに、main の新しい commit の開発版が保管されている
      And 別の開発版の commit が、main に無い
      When GitHub が、その commit の開発版の保管を開始する
      Then 開発版の commit が main に無いことが表示される
      And 保管用のブランチの内容が変わらない

    @system-integration @scenario-ci-external-interface-003
    Scenario: 最新のリリースのタグが main に無い commit を指していると、リリース版を作成せずに失敗する
      Given プラグイン A の最新のリリースのタグが、main に無い commit を指している
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then リリース版の作成が失敗する
      And プラグイン A のタグと commit が表示される

    @system-integration @scenario-ci-external-interface-004
    Scenario: 1 つのテストスイートの結果の commit が main に無いと、そのテストスイートだけを表示して失敗する
      Given テストスイート A の結果の commit が、main に無い
      And テストスイート B の結果の commit が、main にある
      When GitHub が、開発版のテストレポートの作成を開始する
      Then テストレポートの作成が失敗する
      And テストスイート A の名前と commit だけが表示される
      And テストレポートが作成されない

    @system @scenario-ci-external-interface-005
    Scenario: 2 つのテストスイートの結果の commit が main に無いと、両方のテストスイートを表示して失敗する
      Given テストスイート A と B の結果の commit が、どちらも main に無い
      When GitHub が、開発版のテストレポートの作成を開始する
      Then テストレポートの作成が失敗する
      And テストスイート A と B の名前と commit が表示される
      And テストレポートが作成されない

  @req-ci-external-interface-002
  Rule: リリースのコミットの main への反映とドキュメントサイトの更新は、同時に追加されたほかの変更を上書きしない

    @system-integration @scenario-ci-external-interface-006
    Scenario: リリースのコミットの作成の後に、main に commit が追加されると、追加された commit を残してリリースのコミットを反映する
      Given リリースのコミットの作成の後に、main に commit が追加された
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @scenario-ci-external-interface-007
    Scenario: 反映の直前に、main に commit が追加されると、追加された commit を残して反映をやり直す
      Given リリースのコミットを反映する直前に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @scenario-ci-external-interface-008
    Scenario: 反映の受け付けの間に、main に commit が追加されると、追加された commit を残して反映をやり直す
      Given リモートのリポジトリが反映を受け付けている間に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system-integration @scenario-ci-external-interface-009
    Scenario: 開発版の保管の途中で PR のプレビューが追加されると、開発版とプレビューを両方とも保管する
      Given 開発版の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される
      When GitHub が、開発版の保管を開始する
      Then 2 回目の試行で、開発版が保管される
      And PR #9 のプレビューが、保管用のブランチに残る

    @system @scenario-ci-external-interface-010
    Scenario: 反映の直前に、main に commit が 2 回連続して追加されると、3 回目の試行で反映する
      Given リリースのコミットの 1 回目と 2 回目の反映の直前に、main に commit が追加される
      And リリースのコミットの 3 回目の反映の直前に、main に commit が追加されない
      When GitHub が、リリースのコミットの main への反映を開始する
      Then 反映が拒否されるたびに、リリースのコミットが main の最新の commit とマージされる
      And 3 回目の試行で、リリースのコミットが main に反映される

    @system @scenario-ci-external-interface-011
    Scenario: main のほかの更新の途中で反映が拒否されると、追加された commit を残して反映をやり直す
      Given main のほかの更新の途中で、リリースのコミットの反映が拒否される
      And 反映の拒否の後に、main に commit が追加される
      When GitHub が、リリースのコミットの main への反映を開始する
      Then リリースのコミットが、main にマージされる
      And 追加された commit が、main に残る

    @system @scenario-ci-external-interface-012
    Scenario: 開発版の保管の途中で PR のプレビューが 2 回連続して追加されると、開発版と 2 つのプレビューをすべて保管する
      Given 開発版の 1 回目の保管の途中で、保管用のブランチに PR #9 のプレビューが追加される
      And 開発版の 2 回目の保管の途中で、保管用のブランチに PR #10 のプレビューが追加される
      When GitHub が、開発版の保管を開始する
      Then 3 回目の試行で、開発版が保管される
      And PR #9 のプレビューが、保管用のブランチに残る
      And PR #10 のプレビューが、保管用のブランチに残る

  @req-ci-external-interface-003
  Rule: ドキュメントサイトは、リリース版のページとテストレポートを、プラグインと pecot-actions ごとに、正式版の最新のバージョンのタグの commit から作成する

    @system-integration @scenario-ci-external-interface-013
    Scenario: 正式版とプレリリースのタグがあると、正式版の最新のバージョンから作成する
      Given プラグイン A に、正式版の 1.9.0 とプレリリースの 2.0.0-rc.1 のタグがある
      And プラグイン B に、正式版の 0.1.0 と 0.2.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then プラグイン A のページが、1.9.0 の commit から作成される
      And プラグイン B のページが、0.2.0 の commit から作成される
      And プラグインに共通のページが、最も新しい 0.2.0 の commit から作成される

    @system-integration @scenario-ci-external-interface-014
    Scenario: 設定と異なる形式の新しいタグがあると、設定された形式のタグから作成する
      Given pecot-actions のタグの形式が、プラグインのタグと異なる形式に設定されている
      And pecot-actions に、設定された形式の 1.0.0 と、プラグインと同じ形式の 9.0.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then pecot-actions のページが、1.0.0 の commit から作成される

    @system-integration @scenario-ci-external-interface-015
    Scenario: 最新のリリースにテストスイートの一覧の無いプラグインがあると、そのプラグインをリリース版のテストレポートから除外する
      Given プラグイン A の最新のリリースに、テストレポートの対象のテストスイートの一覧がある
      And プラグイン B の最新のリリースに、テストレポートの対象のテストスイートの一覧が無い
      When GitHub が、リリース版のテストレポートの作成を開始する
      Then プラグイン A のテストの結果が、最新のリリースの一覧のとおりに含まれる
      And プラグイン B が、テストレポートの対象から除外される

    @system @scenario-ci-external-interface-016
    Scenario: バージョンが 1.9.0 と 1.10.0 のタグがあると、1.10.0 から作成する
      Given プラグイン A に、正式版の 1.9.0 と 1.10.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then プラグイン A のページが、1.10.0 の commit から作成される

    @system @scenario-ci-external-interface-017
    Scenario: スキルだけの pecot-coordinator に 0.6.1 と 0.7.0 のタグがあると、pecot-coordinator のページを 0.7.0 から作成する
      Given pecot-coordinator に、正式版の 0.6.1 と 0.7.0 のタグがある
      When GitHub が、リリース版のドキュメントサイトの作成を開始する
      Then pecot-coordinator のページが、0.7.0 の commit から作成される

    @system @scenario-ci-external-interface-018
    Scenario: スキルだけの pecot-coordinator の最新のリリースにテストスイートの一覧があると、そのリリースのテストの結果を含める
      Given pecot-coordinator 0.7.0 に、テストレポートの対象のテストスイートの一覧がある
      When GitHub が、リリース版のテストレポートの作成を開始する
      Then pecot-coordinator のテストの結果が、0.7.0 の結果になる

  @req-ci-external-interface-004
  Rule: ボードを同期する Lambda は、GitHub の webhook を受信すると、Tracker を更新するワークフローを起動する。脆弱性の alert のイベントでは、`security-alerts.yml` を起動する。Dependabot の PR のイベントと、`dependabot/` のブランチのワークフローの実行の完了のイベントでは、`dependabot-prs.yml` を起動する

    @system @scenario-ci-external-interface-019
    Scenario: Dependabot の alert のイベントを受信すると、`security-alerts.yml` を起動する
      Given Lambda に、脆弱性の alert の webhook の secret が設定されている
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then `security-alerts.yml` が起動される
      And ワークフローの起動の成功が、GitHub に返る

    @system @scenario-ci-external-interface-020
    Scenario: Dependabot が作成していない PR のイベントを受信すると、ワークフローを起動しない
      Given Lambda に、Dependabot の PR の webhook の secret が設定されている
      When GitHub が、開発者の作成した PR のイベントを送信する
      Then ワークフローが起動されない
      And 対象の PR でないことが、GitHub に返る

    @system @scenario-ci-external-interface-021
    Scenario: ワークフローの起動に失敗すると、GitHub に失敗を返す
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ワークフローの起動の失敗が、GitHub に返る

  @req-ci-external-interface-005
  Rule: ボードを同期する Lambda は、スケジュールで起動されると、4 つのワークフローを起動する。4 つは、`security-alerts.yml`・`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml`。1 つの起動に失敗しても、残りの 3 つを起動し、実行を失敗で終了する

    @system @scenario-ci-external-interface-022
    Scenario: 1 つのワークフローの起動に失敗すると、残りの 3 つを起動してから失敗する
      Given GitHub が、`dependabot-prs.yml` の起動の要求にだけエラーを返す
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then 残りの 3 つのワークフローが起動される
      And Lambda の実行が失敗する

  @req-ci-external-interface-006
  Rule: MCP サーバの npm パッケージは、プラグインのすべてのツールを公開する

    @system-integration @scenario-ci-external-interface-023
    Scenario Outline: クライアントが <plugin> のツールの一覧を取得すると、インタフェース定義書のすべてのツールを返す
      Given リリースの処理で作成した <plugin> の npm パッケージが、空のディレクトリにインストールされている
      When クライアントが、<plugin> の MCP サーバからツールの一覧を取得する
      Then <plugin> のインタフェース定義書と同じ名前のツールが返る

      Examples:
        | plugin         |
        | pecot-tools    |
        | pecot-workflow |
        | pecot-visual   |

  @req-ci-external-interface-007
  Rule: CI は、シナリオの実行が完了すると、Cucumber Messages の結果を、実行の artifact に保存する

    @component-integration @scenario-ci-external-interface-024
    Scenario: PR の CI がシナリオを実行すると、Cucumber Messages のファイルを artifact からダウンロードできる
      Given シナリオを変更した PR がある
      When GitHub が、PR の CI を実行する
      Then CI の実行の artifact に、実行したシナリオの結果の Cucumber Messages のファイルがある

    @component-integration @scenario-ci-external-interface-025
    Scenario: PR の CI でシナリオが 1 つ失敗すると、失敗したシナリオの結果を artifact からダウンロードできる
      Given 失敗するシナリオを追加した PR がある
      When GitHub が、PR の CI を実行する
      Then CI の実行の artifact に、失敗したシナリオの結果の Cucumber Messages のファイルがある
