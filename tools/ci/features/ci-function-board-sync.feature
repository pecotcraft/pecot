Feature: ボードを同期する Lambda

  @CI-FUNCTION-BOARD_SYNC-001
  Rule: ボードを同期する Lambda は、GitHub の webhook を受信すると、Tracker を更新するワークフローを起動する。脆弱性の alert のイベントでは、`security-alerts.yml` を起動する。Dependabot の PR のイベントと、`dependabot/` のブランチのワークフローの実行の完了のイベントでは、`dependabot-prs.yml` を起動する

    @system @CI-FUNCTION-BOARD_SYNC-001-001
    Scenario: Dependabot の alert のイベントを受信すると、`security-alerts.yml` を起動する
      Given Lambda に、脆弱性の alert の webhook の secret が設定されている
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then `security-alerts.yml` が起動される
      And イベントの受信の成功が、GitHub に返る

    @system @CI-FUNCTION-BOARD_SYNC-001-002
    Scenario: Dependabot が作成していない PR のイベントを受信すると、ワークフローを起動しない
      Given Lambda に、Dependabot の PR の webhook の secret が設定されている
      When GitHub が、開発者の作成した PR のイベントを送信する
      Then ワークフローが起動されない
      And 対象の PR でないことが、GitHub に返る

  @CI-FUNCTION-BOARD_SYNC-002
  Rule: ボードを同期する Lambda は、スケジュールで起動されると、4 つのワークフローの起動の要求を、GitHub へ順番に送信する

    @system @CI-FUNCTION-BOARD_SYNC-002-001
    Scenario: スケジュールの時刻になると、GitHub が、4 つのワークフローの起動の要求を順番に受信する
      Given GitHub が、ワークフローの起動の要求を受け付ける
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then GitHub が、`security-alerts.yml` と `dependabot-prs.yml` の起動の要求を受信する
      And GitHub が、`pecot-board-sync.yml` と `issue-surface-drift.yml` の起動の要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

  @CI-FUNCTION-BOARD_SYNC-003
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もしレート制限以外の原因でワークフローの起動に失敗したなら、残りのワークフローを起動する

    @system @CI-FUNCTION-BOARD_SYNC-003-001
    Scenario: `dependabot-prs.yml` の起動がレート制限以外のエラーで失敗すると、残りの 3 つを起動してから失敗する
      Given GitHub が、`dependabot-prs.yml` の起動の要求にだけ、レート制限以外のエラーを返す
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then 残りの 3 つのワークフローが起動される
      And Lambda の実行が失敗する

  @CI-FUNCTION-BOARD_SYNC-004
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もしワークフローの起動に失敗したなら、実行を失敗で終了する

  @CI-FUNCTION-BOARD_SYNC-005
  Rule: ボードを同期する Lambda は、スケジュールの実行の間、もし GitHub がレート制限のエラーを返したなら、残りの要求を送信しない

    @system @CI-FUNCTION-BOARD_SYNC-005-001
    Scenario: `dependabot-prs.yml` の起動が「You have exceeded a secondary rate limit」のエラーで失敗すると、残りの 2 つの起動の要求を送信せずに失敗する
      Given GitHub が、`dependabot-prs.yml` の起動を「You have exceeded a secondary rate limit」のエラーで拒否する
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then `security-alerts.yml` が起動される
      And GitHub が、`dependabot-prs.yml` の起動の要求の後に、ほかの要求を受信しない
      And Lambda の実行が失敗する

  @CI-FUNCTION-BOARD_SYNC-006
  Rule: ボードを同期する Lambda は、もしワークフローを起動できなかったなら、起動できなかったワークフローの名前と原因をログに出力する

    @system @CI-FUNCTION-BOARD_SYNC-006-001
    Scenario: `dependabot-prs.yml` の起動が「You have exceeded a secondary rate limit」のエラーで失敗すると、起動できない 3 つの名前と原因をログに出力する
      Given GitHub が、`dependabot-prs.yml` の起動を「You have exceeded a secondary rate limit」のエラーで拒否する
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then ログに、`dependabot-prs.yml`・`pecot-board-sync.yml`・`issue-surface-drift.yml` を起動できなかったことが出力される
      And ログに、3 つのワークフローを起動できなかった原因として、レート制限が出力される

    @system @CI-FUNCTION-BOARD_SYNC-006-002
    Scenario: 脆弱性の alert のイベントで `security-alerts.yml` の起動が状態コード 500 で失敗すると、名前と状態コードをログに出力する
      Given GitHub が、`security-alerts.yml` の起動の要求に、状態コード 500 のエラーを返す
      When GitHub が、脆弱性の alert のイベントを送信する
      Then ログに、`security-alerts.yml` を起動できなかったことが出力される
      And ログに、`security-alerts.yml` を起動できなかった原因として、状態コード 500 が出力される

  @CI-FUNCTION-BOARD_SYNC-007
  Rule: ボードを同期する Lambda は、もし SSM からの秘密鍵の取得がタイムアウトを超えたなら、取得を中止する

    @system @CI-FUNCTION-BOARD_SYNC-007-001
    Scenario: alert のイベントの処理で SSM が 3 秒を超えても応答しないと、ワークフローを起動せずに、GitHub にエラーを返す
      Given SSM が、秘密鍵の取得の要求に、3 秒を超えても応答しない
      When GitHub が、このリポジトリの脆弱性の alert のイベントを送信する
      Then ワークフローが起動されない
      And 秘密鍵の取得の失敗が、GitHub に返る

    @system @CI-FUNCTION-BOARD_SYNC-007-002
    Scenario: スケジュールの実行で SSM が 3 秒を超えても応答しないと、4 つのワークフローを起動できなかったことをログに出力する
      Given SSM が、秘密鍵の取得の要求に、3 秒を超えても応答しない
      When AWS が、スケジュールの時刻に Lambda を起動する
      Then ログに、`security-alerts.yml` と `dependabot-prs.yml` を起動できなかったことが出力される
      And ログに、`pecot-board-sync.yml` と `issue-surface-drift.yml` を起動できなかったことが出力される
      And Lambda の実行が失敗する

  @CI-FUNCTION-BOARD_SYNC-008
  Rule: ボードを同期する Lambda は、GitHub の応答を待つ間、次の要求を GitHub に送信しない

    @system @CI-FUNCTION-BOARD_SYNC-008-001
    Scenario: 脆弱性の alert のイベントを同時に 3 件受信すると、3 件の起動の要求を順番に送信する
      Given GitHub が、ワークフローの起動の要求を受け付ける
      When GitHub が、脆弱性の alert のイベントを同時に 3 件送信する
      Then `security-alerts.yml` が 3 回起動される
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system @CI-FUNCTION-BOARD_SYNC-008-002
    Scenario: スケジュールの実行の間に脆弱性の alert のイベントを受信すると、5 件の起動の要求を順番に送信する
      Given AWS が、スケジュールの時刻に Lambda を起動した
      When GitHub が、スケジュールの実行の間に、脆弱性の alert のイベントを送信する
      Then GitHub が、5 件の起動の要求を受信する
      And GitHub が、各要求を、前の要求への応答の後に受信する

    @system-integration @aws @CI-FUNCTION-BOARD_SYNC-008-003
    Scenario: GitHub が 1 件目の起動の要求に応答していない間に 2 件目のイベントを受信すると、応答の後に 2 件目の要求を送信する
      Given GitHub が、1 件目のイベントの起動の要求に応答していない
      When GitHub が、2 件目の脆弱性の alert のイベントを送信する
      Then GitHub が、1 件目の要求に応答するまで、2 件目の起動の要求を受信しない
      And GitHub が、1 件目の要求への応答の後に、2 件目の起動の要求を受信する

  @CI-FUNCTION-BOARD_SYNC-009
  Rule: ボードを同期する Lambda は、ワークフローを起動するイベントを受信すると、起動の完了を待たずに、受信の成功を GitHub に返す

    @system @CI-FUNCTION-BOARD_SYNC-009-001
    Scenario: GitHub が起動の要求に応答していないとき、脆弱性の alert のイベントを受信すると、受信の成功を返す
      Given GitHub が、ワークフローの起動の要求に応答していない
      When GitHub が、脆弱性の alert のイベントを送信する
      Then イベントの受信の成功が、GitHub に返る

    @system @CI-FUNCTION-BOARD_SYNC-009-002
    Scenario: `security-alerts.yml` の起動が状態コード 500 で失敗すると、受信の成功を返す
      Given GitHub が、`security-alerts.yml` の起動の要求に、状態コード 500 のエラーを返す
      When GitHub が、脆弱性の alert のイベントを送信する
      Then イベントの受信の成功が、GitHub に返る

  @CI-FUNCTION-BOARD_SYNC-010
  Rule: ボードを同期する Lambda は、もし受信したイベントを保存できなかったなら、受信の失敗を GitHub に返す

    @system @CI-FUNCTION-BOARD_SYNC-010-001
    Scenario: AWS がイベントの保存の要求にエラーを返すと、受信の失敗を返す
      Given AWS が、イベントの保存の要求にエラーを返す
      When GitHub が、脆弱性の alert のイベントを送信する
      Then イベントの受信の失敗が、GitHub に返る

  @CI-FUNCTION-BOARD_SYNC-011
  Rule: ボードを同期する Lambda は、もし GitHub がレート制限のエラーを返したなら、待機の時間が経過するまで、次の要求を GitHub に送信しない

    @system @CI-FUNCTION-BOARD_SYNC-011-001
    Scenario: GitHub が 120 秒の待機を指定したレート制限のエラーを返すと、120 秒の経過の後に次のイベントのワークフローを起動する
      Given GitHub が、`security-alerts.yml` の起動を、120 秒の待機を指定したレート制限のエラーで拒否する
      When GitHub が、脆弱性の alert のイベントと、Dependabot の PR のイベントを続けて送信する
      Then GitHub が、120 秒が経過するまで、`dependabot-prs.yml` の起動の要求を受信しない
      And 120 秒の経過の後に、`dependabot-prs.yml` が起動される
      And GitHub が、`security-alerts.yml` の起動の要求を 1 回だけ受信する

    @system @CI-FUNCTION-BOARD_SYNC-011-002
    Scenario: GitHub が待機の時間を指定しないレート制限のエラーを返すと、60 秒の経過の後に次のイベントのワークフローを起動する
      Given GitHub が、`security-alerts.yml` の起動を、待機の時間を指定しないレート制限のエラーで拒否する
      When GitHub が、脆弱性の alert のイベントと、Dependabot の PR のイベントを続けて送信する
      Then GitHub が、60 秒が経過するまで、`dependabot-prs.yml` の起動の要求を受信しない
      And 60 秒の経過の後に、`dependabot-prs.yml` が起動される

    @system-integration @aws @CI-FUNCTION-BOARD_SYNC-011-003
    Scenario: GitHub が 5 秒の待機を指定したレート制限のエラーを返すと、5 秒の経過の後に次のイベントのワークフローを起動する
      Given GitHub が、`security-alerts.yml` の起動を、5 秒の待機を指定したレート制限のエラーで拒否する
      When GitHub が、脆弱性の alert のイベントと、Dependabot の PR のイベントを続けて送信する
      Then GitHub が、5 秒が経過するまで、`dependabot-prs.yml` の起動の要求を受信しない
      And 5 秒の経過の後に、`dependabot-prs.yml` が起動される
