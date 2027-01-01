Feature: tracker sync

  判断が必要な PR や alert などの一覧を、Tracker の Issue に反映する action です。定期に実行するワークフローが使用します。

  @req-tracker-sync-001
  Rule: tracker-sync は、もし GitHub がレート制限エラーを返したなら、残りの要求を送信せず、step を失敗にする

    @system @scenario-tracker-sync-001
    Scenario: GitHub が Dependabot alert の取得に「API rate limit exceeded」のエラーを返すと、code scanning alert を取得せず、step は失敗する
      Given GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then GitHub が、Dependabot alert の一覧の取得の要求の後に、ほかの要求を受信しない
      And tracker-sync の step は失敗する

    @system @scenario-tracker-sync-002
    Scenario: GitHub が Tracker の本文の更新に「You have exceeded a secondary rate limit」のエラーを返すと、ボードへ追加せず、step は失敗する
      Given リポに、セキュリティの alert の Tracker がある
      And その Tracker に記載されていない Dependabot alert がある
      And GitHub が、Tracker の本文の更新を「You have exceeded a secondary rate limit」のエラーで拒否する
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then GitHub が、Tracker の本文の更新の要求の後に、ほかの要求を受信しない
      And tracker-sync の step は失敗する

  @req-tracker-sync-002
  Rule: tracker-sync は、もしレート制限が原因で要求の送信を停止したなら、停止の原因と、再実行できる時刻をログに出力する

    @system @scenario-tracker-sync-003
    Scenario: Dependabot alert の一覧の取得へのエラーの応答に、解除の時刻 2026-12-31T01:00:00Z があると、その時刻を、再実行できる時刻に出力する
      Given GitHub が、Dependabot alert の一覧の取得を「API rate limit exceeded」のエラーで拒否する
      And エラーの応答のレート制限の残りが 0 になっている
      And エラーの応答のレート制限の解除の時刻が 2026-12-31T01:00:00Z になっている
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then ログに、`error: GitHub API rate limit reached` から始まる行が出力される
      And その行に、`the remaining requests were not sent` が含まれる
      And その行に、`re-run this job after 2026-12-31T01:00:00Z` が含まれる

  @req-tracker-sync-003
  Rule: tracker-sync は、もし GitHub の API のレート制限の残りが 0 なら、ほかの要求を送信せずに、step を失敗にする

    @system @scenario-tracker-sync-004
    Scenario: REST API のレート制限の残りが 0 だと、alert の一覧を取得せずに、tracker-sync の step は失敗する
      Given GitHub の REST API のレート制限の残りが 0 になっている
      When 利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する
      Then GitHub が、レート制限の残りの取得の要求の後に、ほかの要求を受信しない
      And tracker-sync の step は失敗する
