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
  Rule: ボードを同期する Lambda は、スケジュールで起動されると、4 つのワークフローの起動の要求を、GitHub へ順番に送信する

    @system @REPO-FUNCTION-BOARD_SYNC-002-001
    Scenario: スケジュールの時刻になると、GitHub が、4 つのワークフローの起動の要求を順番に受信する
      Given GitHub が、ワークフローの起動の要求を受け付ける
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then GitHub が、`security-alerts.yml` と `dependabot-prs.yml` の起動の要求を受信する
      And GitHub が、`pecot-board-sync.yml` と `issue-surface-drift.yml` の起動の要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

  @REPO-FUNCTION-BOARD_SYNC-003
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もしレート制限以外の原因でワークフローの起動に失敗したなら、残りのワークフローを起動する

    @system @REPO-FUNCTION-BOARD_SYNC-003-001
    Scenario: `dependabot-prs.yml` の起動がレート制限以外のエラーで失敗すると、残りの 3 つを起動してから失敗する
      Given GitHub が、`dependabot-prs.yml` の起動の要求にだけ、レート制限以外のエラーを返す
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then 残りの 3 つのワークフローが起動される
      And Lambda の実行が失敗する

  @REPO-FUNCTION-BOARD_SYNC-004
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もしワークフローの起動に失敗したなら、実行を失敗で終了する

  @REPO-FUNCTION-BOARD_SYNC-005
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もし GitHub がレート制限のエラーを返したなら、残りの要求を送信しない

    @system @REPO-FUNCTION-BOARD_SYNC-005-001
    Scenario: `dependabot-prs.yml` の起動が「You have exceeded a secondary rate limit」のエラーで失敗すると、残りの 2 つの起動の要求を送信せずに失敗する
      Given GitHub が、`dependabot-prs.yml` の起動を「You have exceeded a secondary rate limit」のエラーで拒否する
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then `security-alerts.yml` が起動される
      And GitHub が、`dependabot-prs.yml` の起動の要求の後に、ほかの要求を受信しない
      And Lambda の実行が失敗する

  @REPO-FUNCTION-BOARD_SYNC-006
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もしレート制限が原因でワークフローを起動できなかったなら、起動できなかったワークフローの名前と原因をログに出力する

    @system @REPO-FUNCTION-BOARD_SYNC-006-001
    Scenario: `dependabot-prs.yml` の起動が「You have exceeded a secondary rate limit」のエラーで失敗すると、起動できない 3 つの名前と原因をログに出力する
      Given GitHub が、`dependabot-prs.yml` の起動を「You have exceeded a secondary rate limit」のエラーで拒否する
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then ログに、`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml` を起動できなかったことが出力される
      And ログに、3 つのワークフローを起動できなかった原因として、レート制限が出力される

  @REPO-FUNCTION-BOARD_SYNC-007
  Rule: ボードを同期する Lambda は、署名が webhook の secret と一致しない要求では、ワークフローを起動しない

    @system @REPO-FUNCTION-BOARD_SYNC-007-001
    Scenario: ほかの App の secret で署名した要求を受信すると、ワークフローを起動しない
      Given Dependabot の PR のイベントの署名が、ほかの App の secret で作成されている
      When GitHub 以外の送信元が、そのイベントを Lambda に送信する
      Then ワークフローが起動されない
      And 署名の誤りが、送信元に返る

  @REPO-FUNCTION-BOARD_SYNC-008
  Rule: ボードを同期する Lambda は、token・エラーメッセージ・webhook の本文を、ログに出力しない。本文のうち、`action` と alert の番号だけは出力する

    @system @REPO-FUNCTION-BOARD_SYNC-008-001
    Scenario: ワークフローの起動に失敗すると、token とエラーメッセージを除いて、失敗をログに出力する
      Given GitHub が、ワークフローの起動の要求にエラーを返す
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ログに、ワークフローの起動に失敗したことが出力される
      And ログに、token が出力されない
      And ログに、エラーメッセージが出力されない

  @REPO-FUNCTION-BOARD_SYNC-009
  Rule: ボードを同期する Lambda は、もし SSM からの秘密鍵の取得がタイムアウトを超えたなら、取得を中止する

    @system @REPO-FUNCTION-BOARD_SYNC-009-001
    Scenario: alert のイベントの処理で SSM が 3 秒を超えても応答しないと、ワークフローを起動せずに、GitHub にエラーを返す
      Given SSM が、秘密鍵の取得の要求に、3 秒を超えても応答しない
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ワークフローが起動されない
      And 秘密鍵の取得の失敗が、GitHub に返る

    @system @REPO-FUNCTION-BOARD_SYNC-009-002
    Scenario: スケジュールの実行で SSM が 3 秒を超えても応答しないと、4 つのワークフローを起動できなかったことをログに出力する
      Given SSM が、秘密鍵の取得の要求に、3 秒を超えても応答しない
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then ログに、`security-alerts.yml` と `dependabot-prs.yml` を起動できなかったことが出力される
      And ログに、`pecot-board-sync.yml` と `issue-surface-drift.yml` を起動できなかったことが出力される
      And Lambda の実行が失敗する
