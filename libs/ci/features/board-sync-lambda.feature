Feature: ボードを同期する Lambda

  @req-board-sync-lambda-001
  Rule: ボードを同期する Lambda は、GitHub の webhook を受信すると、Tracker を更新するワークフローを起動する。脆弱性の alert のイベントでは、`security-alerts.yml` を起動する。Dependabot の PR のイベントと、`dependabot/` のブランチのワークフローの実行の完了のイベントでは、`dependabot-prs.yml` を起動する

    @system @scenario-board-sync-lambda-001
    Scenario: Dependabot の alert のイベントを受信すると、`security-alerts.yml` を起動する
      Given Lambda に、脆弱性の alert の webhook の secret が設定されている
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then `security-alerts.yml` が起動される
      And ワークフローの起動の成功が、GitHub に返る

    @system @scenario-board-sync-lambda-002
    Scenario: Dependabot が作成していない PR のイベントを受信すると、ワークフローを起動しない
      Given Lambda に、Dependabot の PR の webhook の secret が設定されている
      When GitHub が、開発者の作成した PR のイベントを送信する
      Then ワークフローが起動されない
      And 対象の PR でないことが、GitHub に返る

    @system @scenario-board-sync-lambda-003
    Scenario: ワークフローの起動に失敗すると、GitHub に失敗を返す
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ワークフローの起動の失敗が、GitHub に返る

  @req-board-sync-lambda-002
  Rule: ボードを同期する Lambda は、スケジュールで起動されると、4 つのワークフローを起動する。4 つは、`security-alerts.yml`・`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml`。1 つの起動に失敗しても、残りの 3 つを起動し、実行を失敗で終了する

    @system @scenario-board-sync-lambda-004
    Scenario: 1 つのワークフローの起動に失敗すると、残りの 3 つを起動してから失敗する
      Given GitHub が、`dependabot-prs.yml` の起動の要求にだけエラーを返す
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then 残りの 3 つのワークフローが起動される
      And Lambda の実行が失敗する
