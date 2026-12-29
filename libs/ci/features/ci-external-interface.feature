Feature: 外部インタフェース

  @req-ci-external-interface-001
  Rule: main に無い commit を、リリースと、ドキュメントサイトのリリース版・開発版の対象にしない

    @system-integration
    Scenario: 本番のリリースで main に無い commit の SHA を指定すると、リリースせずに失敗する
      Given 開発者が、`sha` に、origin の main に無い commit の完全な SHA を指定している
      When 開発者が、`release.yml` を本番で実行する
        """
        {"dry-run": false, "sha": "$SHA"}
        """
      Then `sha` の確認が失敗し、リリースが実行されない

    @system-integration
    Scenario: main に無い commit の開発版は、保管しない
      Given 保管用のブランチに、main の commit の開発版が保管されている
      And 別の開発版の commit が、main から分岐したブランチにだけある
      When `pages-deploy.yml` が、その開発版を受け取る
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$TOPIC"}}
        """
      Then 開発版の commit が main の祖先でないことが、概要に表示される
      And 保管用のブランチの内容が変わらない

    @system-integration
    Scenario: リリースのタグが main に無い commit を指していると、リリース版を作成せずに失敗する
      Given プラグイン `a` の最新のタグが、main から分岐したブランチの commit を指している
      When `pages-build.yml` が、リリース版の定義書の内容を決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main
        """
      Then 終了コード 1 で終了し、タグの名前と commit が表示される

    @system-integration
    Scenario: 1 つのテストスイートの結果の commit が main に無いと、開発版のテストレポートを作成せずに失敗する
      Given テストスイート `a:test` の結果の commit が、main から分岐したブランチにだけある
      And テストスイート `b:test` の結果の commit が、main にある
      When `test-report.yml` が、開発版のテストレポートを作成する
        """
        python3 $GENERATE --sources $SOURCES --output $REPORT
        """
      Then 終了コード 1 で終了する
      And `a:test` の名前と commit だけが表示される
      And テストレポートが作成されない

    @system
    Scenario: 2 つのテストスイートの結果の commit が main に無いと、2 つの名前と commit を表示して失敗する
      Given テストスイート `a:test` と `b:test` の結果の commit が、どちらも main に無い
      When `test-report.yml` が、開発版のテストレポートを作成する
        """
        python3 $GENERATE --sources $SOURCES --output $REPORT
        """
      Then 終了コード 1 で終了する
      And `a:test` と `b:test` の名前と commit が表示される
      And テストレポートが作成されない

  @req-ci-external-interface-002
  Rule: リリースのコミットの main への反映とドキュメントサイトの更新は、同時に追加されたほかの変更を上書きしない

    @system-integration
    Scenario: リリースの実行中に main へ commit が追加されていると、main とリリースのコミットをマージして反映する
      Given リリースのコミットの作成の後に、origin の main に commit が 1 件追加されている
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then origin の main の先頭がマージのコミットになり、その親が、追加された commit とリリースのコミットになる

    @system-integration
    Scenario: push の直前に main へ commit が追加されると、リリースのコミットの反映をやり直す
      Given `release.yml` が main を取得した後、push する前に、origin の main に commit が 1 件追加される
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then origin の main の先頭がマージのコミットになり、その親に、追加された commit が含まれる

    @system-integration
    Scenario: push の受け付け中に main へ commit が追加されると、リリースのコミットの反映をやり直す
      Given origin が `release.yml` の push を受け付けている間に、origin の main に commit が 1 件追加される
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then origin の main の先頭がマージのコミットになる
      And マージのコミットの親に、追加された commit が含まれる

    @system-integration
    Scenario: push の直前に PR のプレビューが追加されても、開発版と PR のプレビューを両方とも保管する
      Given `pages-deploy.yml` が保管用のブランチを取得した後、push する前に、別の保管が PR #9 のプレビューを保管する
      When `pages-deploy.yml` が、開発版の定義書を保管する
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C1"}}
        """
      Then 保管用のブランチに、PR #9 のプレビューと新しい開発版の両方がある

    @system
    Scenario: main への push が 2 回連続して「fetch first」で拒否されると、main を取得し直して、3 回目の push で反映する
      Given main への 1 回目と 2 回目の push の直前に、origin の main に commit が 1 件ずつ追加され、push が「fetch first」で拒否される
      And 3 回目の push の直前には、origin の main に commit が追加されない
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then push が拒否されるたびに、取得し直した main の先頭とリリースのコミットのマージのコミットが作成される
      And 3 回目の push で、マージのコミットが main に反映される

    @system
    Scenario: main への push が拒否された後に main の更新が完了すると、リリースのコミットの反映をやり直す
      Given ほかの push が origin の main を更新している途中で、`release.yml` の push が拒否される
      And 拒否の後に、origin の main に commit が 1 件追加される
      When `release.yml` が、リリースのコミットを main に反映する
        """
        libs/ci/bin/release-land.sh $BASE release/run-1-1
        """
      Then origin の main の先頭がマージのコミットになる
      And マージのコミットの親に、追加された commit が含まれる

    @system
    Scenario: push の直前に PR のプレビューが 2 回連続して追加されても、開発版と 2 つのプレビューをすべて保管する
      Given `pages-deploy.yml` の 1 回目の push の直前に、PR #9 のプレビューが保管される
      And `pages-deploy.yml` の 2 回目の push の直前に、PR #10 のプレビューが保管される
      When `pages-deploy.yml` が、開発版の定義書を保管する
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C1"}}
        """
      Then 保管用のブランチに、PR #9 と PR #10 のプレビューと、新しい開発版がある

  @req-ci-external-interface-003
  Rule: ドキュメントサイトは、リリース版のページとテストレポートを、プラグインと pecot-actions ごとに、正式版の最新のバージョンのタグの commit から作成する

    @system-integration
    Scenario: 正式版とプレリリースのタグがあると、正式版の最新のバージョンのタグを選択する
      Given プラグイン `a` に、タグ `a-v1.9.0` と `a-v2.0.0-rc.1` がある
      And プラグイン `b` に、タグ `b-v0.1.0` と `b-v0.2.0` がある
      When `pages-build.yml` が、リリース版の定義書の内容を決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main
        """
      Then `a` は `a-v1.9.0`、`b` は `b-v0.2.0` の commit の内容になる

    @system-integration
    Scenario: タグの形式が <名前>/v<バージョン> のものは、その形式のタグだけから選択する
      Given `acts` のタグの形式が、`acts/v<バージョン>` に設定されている
      And タグ `acts/v1.0.0` と `acts-v9.0.0` がある
      When `pages-build.yml` が、リリース版の定義書の内容を決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main
        """
      Then `acts` は `acts/v1.0.0` の commit の内容になる

    @system-integration
    Scenario: リリース版のテストレポートのテストスイートは、タグの commit の report-lanes.json で決定する
      Given プラグイン `a` の最新のタグの commit に、`report-lanes.json` がある
      And プラグイン `b` の最新のタグの commit には、`report-lanes.json` が無い
      When `test-report.yml` が、リリース版のテストレポートのテストスイートを決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main --report release
        """
      Then `a` のテストスイートが、タグの commit の `report-lanes.json` のとおりになる
      And `b` が、テストレポートに含めないプラグインとして出力される

    @system
    Scenario: バージョンが 1.9.0 と 1.10.0 のタグがあると、1.10.0 のタグを選択する
      Given プラグイン `a` に、タグ `a-v1.9.0` と `a-v1.10.0` がある
      When `pages-build.yml` が、リリース版の定義書の内容を決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main
        """
      Then `a` は `a-v1.10.0` の commit の内容になる

    @system
    Scenario: バージョンが 0.6.1 と 0.7.0 のタグがあると、pecot-coordinator のページに `pecot-coordinator-v0.7.0` の内容を表示する
      Given main の commit に、`pecot-coordinator-v0.6.1` と `pecot-coordinator-v0.7.0` のタグがある
      When 開発者が、リリース版のドキュメントサイトの内容を決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main
        """
      Then リリース版の pecot-coordinator のページの内容が、`pecot-coordinator-v0.7.0` の commit の内容になる

    @system
    Scenario: `pecot-coordinator-v0.7.0` のタグがあると、リリース版のテストレポートに `pecot-coordinator-v0.7.0` のテストの結果を表示する
      Given `pecot-coordinator-v0.7.0` の commit の `report-lanes.json` に、pecot-coordinator のテストスイートがある
      When 開発者が、リリース版のテストレポートの内容を決定する
        """
        python3 libs/ci/src/pages_site/release_sources.py --root $ROOT --main main --report release
        """
      Then pecot-coordinator のテストの結果が、`pecot-coordinator-v0.7.0` の commit の結果になる

  @req-ci-external-interface-004
  Rule: ボードを同期する Lambda は、GitHub の webhook を受信すると、Tracker を更新するワークフローを起動する。脆弱性の alert のイベントでは、`security-alerts.yml` を起動する。Dependabot の PR のイベントと、`dependabot/` のブランチのワークフローの実行の完了のイベントでは、`dependabot-prs.yml` を起動する

    @system
    Scenario: Dependabot の alert のイベントを受信すると、`security-alerts.yml` を起動する
      Given Lambda に、security-alerts の App の webhook の secret が設定されている
      When GitHub が、このリポジトリの `dependabot_alert` のイベントを `/security-alerts` に送信する
        """
        POST /security-alerts
        X-GitHub-Event: dependabot_alert
        """
      Then `security-alerts.yml` が起動される
      And Lambda が、状態コード 202 と `dispatched` を返す

    @system
    Scenario: Dependabot が作成していない PR のイベントでは、ワークフローを起動しない
      Given Lambda に、dependabot-prs の App の webhook の secret が設定されている
      When GitHub が、開発者の作成した PR の `pull_request` のイベントを `/dependabot-prs` に送信する
        """
        POST /dependabot-prs
        X-GitHub-Event: pull_request
        """
      Then ワークフローは起動されない
      And Lambda が、状態コード 202 と `ignored-author` を返す

    @system
    Scenario: ワークフローの起動に失敗すると、GitHub に失敗を返す
      Given GitHub が、ワークフローの起動の要求に状態コード 500 を返す
      When GitHub が、このリポジトリの `dependabot_alert` のイベントを `/security-alerts` に送信する
        """
        POST /security-alerts
        X-GitHub-Event: dependabot_alert
        """
      Then Lambda が、状態コード 502 と `dispatch failed` を返す

  @req-ci-external-interface-005
  Rule: ボードを同期する Lambda は、スケジュールで起動されると、4 つのワークフローを起動する。4 つは、`security-alerts.yml`・`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml`。1 つの起動に失敗しても、残りの 3 つを起動し、実行を失敗で終了する

    @system
    Scenario: 1 つのワークフローの起動に失敗しても、残りの 3 つを起動する
      Given GitHub が、`dependabot-prs.yml` の起動の要求にだけ、状態コード 500 を返す
      When EventBridge Scheduler が、Lambda を起動する
        """
        {"source": "pecot-scheduler"}
        """
      Then 残りの 3 つのワークフローが起動される
      And Lambda の実行が、失敗で終了する

  @req-ci-external-interface-006
  Rule: MCP サーバの npm パッケージは、プラグインのすべてのツールを公開する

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
