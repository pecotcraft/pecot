Feature: ボードを同期する Lambda

  @REPO-FUNCTION-BOARD_SYNC-001
  Rule: ボードを同期する Lambda は、GitHub の webhook を受信すると、Tracker を更新するワークフローを起動する。脆弱性の alert のイベントでは、`security-alerts.yml` を起動する。Dependabot の PR のイベントと、`dependabot/` のブランチのワークフローの実行の完了のイベントでは、`dependabot-prs.yml` を起動する

    @system @REPO-FUNCTION-BOARD_SYNC-001-001
    Scenario: Dependabot の alert のイベントを受信すると、`security-alerts.yml` を起動する
      Given Lambda に、脆弱性の alert の webhook の secret が設定されている
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then `security-alerts.yml` が起動される
      And ワークフローの起動の成功が、GitHub に返る

    @system @REPO-FUNCTION-BOARD_SYNC-001-002
    Scenario: Dependabot が作成していない PR のイベントを受信すると、ワークフローを起動しない
      Given Lambda に、Dependabot の PR の webhook の secret が設定されている
      When GitHub が、開発者の作成した PR のイベントを送信する
      Then ワークフローが起動されない
      And 対象の PR でないことが、GitHub に返る

    @system @REPO-FUNCTION-BOARD_SYNC-001-003
    Scenario: ワークフローの起動に失敗すると、GitHub に失敗を返す
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ワークフローの起動の失敗が、GitHub に返る

  @REPO-FUNCTION-BOARD_SYNC-002
  Rule: ボードを同期する Lambda は、スケジュールで起動されると、4 つのワークフローを起動する。4 つは、`security-alerts.yml`・`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml`。1 つの起動に失敗しても、残りの 3 つを起動し、実行を失敗で終了する

    @system @REPO-FUNCTION-BOARD_SYNC-002-001
    Scenario: 1 つのワークフローの起動に失敗すると、残りの 3 つを起動してから失敗する
      Given GitHub が、`dependabot-prs.yml` の起動の要求にだけエラーを返す
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then 残りの 3 つのワークフローが起動される
      And Lambda の実行が失敗する

  @REPO-FUNCTION-BOARD_SYNC-003
  Rule: ボードを同期する Lambda は、署名が webhook の secret と一致しない要求では、ワークフローを起動しない

    @system @REPO-FUNCTION-BOARD_SYNC-003-001
    Scenario: ほかの App の secret で署名した要求を受信すると、ワークフローを起動しない
      Given Dependabot の PR のイベントの署名が、ほかの App の secret で作成されている
      When GitHub 以外の送信元が、そのイベントを Lambda に送信する
      Then ワークフローが起動されない
      And 署名の誤りが、送信元に返る

  @REPO-FUNCTION-BOARD_SYNC-004
  Rule: ボードを同期する Lambda は、token・エラーメッセージ・webhook の本文を、ログに出力しない。本文のうち、`action` と alert の番号だけは出力する

    @system @REPO-FUNCTION-BOARD_SYNC-004-001
    Scenario: ワークフローの起動に失敗すると、token とエラーメッセージを除いて、失敗をログに出力する
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ログに、ワークフローの起動に失敗したことが出力される
      And ログに、token が出力されない
      And ログに、エラーメッセージが出力されない
