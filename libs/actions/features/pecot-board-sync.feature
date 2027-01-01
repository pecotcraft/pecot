Feature: pecot-board-sync

  Issue と PR の状態を、ボードに反映するワークフローです。Issue か PR の状態が変わったときに実行されます。PR がマージされたときは、その PR の Issue も閉じます。

  @req-pecot-board-sync-001
  Rule: pecot-board-sync.yml は、PR か Issue の状態が変わったときと、利用者が手動で起動したときに、board-sync の action を実行する。マージされた PR のブランチの名前の末尾が `/` と番号のときは、board-sync の action の前に session-finish の action を実行する

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @scenario-pecot-board-sync-001
    Scenario: 前提の Issue を閉じる PR をマージすると、マージを待っていた Issue が Ready の列に移動する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      And ボードに、前提の Issue と、前提の PR のマージを待つ Blocked の Issue がある
      And 前提の Issue を閉じる PR がある
      And PR の作成で開始したボードの同期が完了した
      And 待っていた Issue は、Blocked の列に残っている
      When 利用者が、その PR をマージする
      Then PR の Issue を閉じる処理は成功する
      And ボードの同期は成功する
      And 待っていた Issue が、Ready の列に移動する

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @scenario-pecot-board-sync-002
    Scenario: 前提の Issue を PR 無しで閉じると、ボードの同期が成功し、待っていた Issue の Status が Needs Attention になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      When 利用者が、前提の Issue を PR 無しで閉じる
      Then ボードの同期は成功する
      And 待っていた Issue の Status が、Needs Attention になる
      And 待っていた Issue は、Blocked の列に残る

    @system @scenario-pecot-board-sync-003
    Scenario: ブランチの名前が Issue の番号で終わる PR をマージすると、PR の Issue が閉じ、その Issue を待っていた Issue が Ready になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      And ブランチの名前が前提の Issue の番号で終わる PR がある
      And その PR の本文に、Issue を閉じるキーワードは無い
      When 利用者が、その PR をマージする
      Then PR の Issue が閉じる
      And 待っていた Issue が、Ready の列に移動する

    @system @scenario-pecot-board-sync-004
    Scenario: ブランチの名前が番号で終わらない PR をマージすると、本文のキーワードの Issue を閉じずに、ボードの同期だけを実行する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ブランチの名前が番号で終わらない PR がある
      And その PR の本文に、Issue を閉じるキーワードがある
      When 利用者が、その PR をマージする
      Then 本文のキーワードの Issue は、開いたまま残る
      And ボードの同期は成功する

    @system @scenario-pecot-board-sync-005
    Scenario: 前提の Issue を PR 無しで閉じると、待っていた Issue は Blocked のまま残り、Status が Needs Attention になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      When 利用者が、前提の Issue を PR 無しで閉じる
      Then 待っていた Issue は、Blocked の列に残る
      And 待っていた Issue の Status が、Needs Attention になる

  @req-pecot-board-sync-002
  Rule: 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が無く、`PECOT_BOARD_SYNC_USE_PAT` も `true` でないと、finish と sync の job を実行しない。この場合も、pecot-board-sync.yml の実行は失敗にならない

    @system @scenario-pecot-board-sync-006
    Scenario: `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_BOARD_SYNC_USE_PAT` の無いリポでボードの同期を開始すると、job を実行せず、失敗にならない
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_BOARD_SYNC_USE_PAT` が登録されていない
      When 利用者が、ボードの同期を手動で開始する
      Then finish と sync の job は実行されない
      And ワークフローの実行は、失敗にならない
      And ボードは更新されない

  @req-pecot-board-sync-004
  Rule: Dependabot の操作で起動されたときは、pecot-board-sync.yml は sync の job を実行しない

    @component @scenario-pecot-board-sync-007
    Scenario: Dependabot が PR を作成しても、sync の job は実行されない
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      When Dependabot が、PR を作成する
      Then sync の job は実行されない

  @req-pecot-board-sync-005
  Rule: 変数 `PECOT_BOARD_SYNC_USE_PAT` が true の場合、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` があっても、ボードの同期は PAT でボードを更新する

    @component @scenario-pecot-board-sync-008
    Scenario: App と PAT の両方の設定があるリポで PR をマージすると、App のトークンを発行せずに、PAT でボードを同期する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      And 変数 `PECOT_BOARD_SYNC_USE_PAT` が true になっている
      When 利用者が、PR をマージする
      Then ボードの同期が実行される
      And App のトークンは発行されない
      And ボードの同期は、PAT でボードを更新する
