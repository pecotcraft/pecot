Feature: pecot-board-sync

  Issue と PR の状態を、ボードに反映するワークフローです。Issue か PR の状態が変わったときに実行されます。PR がマージされたときは、その PR の Issue も閉じます。

  @PA-WORKFLOW-PECOT_BOARD_SYNC-001
  Rule: pecot-board-sync.yml は、PR か Issue の状態が変わったときと、利用者が手動で起動したときに、board-sync の action を実行する。マージされた PR のブランチの名前の末尾が `/` と番号のときは、board-sync の action の前に session-finish の action を実行する

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @PA-WORKFLOW-PECOT_BOARD_SYNC-001-001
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

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @PA-WORKFLOW-PECOT_BOARD_SYNC-001-002
    Scenario: 前提の Issue を PR 無しで閉じると、ボードの同期が成功し、待っていた Issue の Status が Needs Attention になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      When 利用者が、前提の Issue を PR 無しで閉じる
      Then ボードの同期は成功する
      And 待っていた Issue の Status が、Needs Attention になる
      And 待っていた Issue は、Blocked の列に残る

    @system @PA-WORKFLOW-PECOT_BOARD_SYNC-001-003
    Scenario: ブランチの名前が Issue の番号で終わる PR をマージすると、PR の Issue が閉じ、その Issue を待っていた Issue が Ready になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      And ブランチの名前が前提の Issue の番号で終わる PR がある
      And その PR の本文に、Issue を閉じるキーワードは無い
      When 利用者が、その PR をマージする
      Then PR の Issue が閉じる
      And 待っていた Issue が、Ready の列に移動する

    @system @PA-WORKFLOW-PECOT_BOARD_SYNC-001-004
    Scenario: ブランチの名前が番号で終わらない PR をマージすると、本文のキーワードの Issue を閉じずに、ボードの同期だけを実行する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ブランチの名前が番号で終わらない PR がある
      And その PR の本文に、Issue を閉じるキーワードがある
      When 利用者が、その PR をマージする
      Then 本文のキーワードの Issue は、開いたまま残る
      And ボードの同期は成功する

    @system @PA-WORKFLOW-PECOT_BOARD_SYNC-001-005
    Scenario: 前提の Issue を PR 無しで閉じると、待っていた Issue は Blocked のまま残り、Status が Needs Attention になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And ボードに、前提の Issue と、それを待つ Blocked の Issue がある
      When 利用者が、前提の Issue を PR 無しで閉じる
      Then 待っていた Issue は、Blocked の列に残る
      And 待っていた Issue の Status が、Needs Attention になる

  @PA-WORKFLOW-PECOT_BOARD_SYNC-002
  Rule: 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が無く、`PECOT_BOARD_SYNC_USE_PAT` も `true` でないと、finish と sync の job を実行しない。この場合も、pecot-board-sync.yml の実行は失敗にならない

    @system @PA-WORKFLOW-PECOT_BOARD_SYNC-002-001
    Scenario: `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_BOARD_SYNC_USE_PAT` の無いリポでボードの同期を開始すると、job を実行せず、失敗にならない
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` と `PECOT_BOARD_SYNC_USE_PAT` が登録されていない
      When 利用者が、ボードの同期を手動で開始する
      Then finish と sync の job は実行されない
      And ワークフローの実行は、失敗にならない
      And ボードは更新されない

  @PA-WORKFLOW-PECOT_BOARD_SYNC-004
  Rule: Dependabot の操作で起動されたときは、pecot-board-sync.yml は sync の job を実行しない

    @component @PA-WORKFLOW-PECOT_BOARD_SYNC-004-001
    Scenario: Dependabot が PR を作成しても、sync の job は実行されない
      Given 利用者のリポに、ボードの同期のワークフローがある
      And GitHub App の設定が登録されている
      When Dependabot が、PR を作成する
      Then sync の job は実行されない

  @PA-WORKFLOW-PECOT_BOARD_SYNC-005
  Rule: 変数 `PECOT_BOARD_SYNC_USE_PAT` が true の場合、変数 `PECOT_WORKFLOW_APP_CLIENT_ID` があっても、ボードの同期は PAT でボードを更新する

    @component @PA-WORKFLOW-PECOT_BOARD_SYNC-005-001
    Scenario: App と PAT の両方の設定があるリポで PR をマージすると、App のトークンを発行せずに、PAT でボードを同期する
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 変数 `PECOT_WORKFLOW_APP_CLIENT_ID` が登録されている
      And 変数 `PECOT_BOARD_SYNC_USE_PAT` が true になっている
      When 利用者が、PR をマージする
      Then ボードの同期が実行される
      And App のトークンは発行されない
      And ボードの同期は、PAT でボードを更新する

  @PA-WORKFLOW-PECOT_BOARD_SYNC-006
  Rule: pecot-board-sync.yml は、ボードの同期の実行の間、次の同期が開始されると、100 件までの待機中の同期を、取り消さずに 1 件ずつ実行する

    @system-integration @github @sandbox-exclusive @sandbox-main-pecot-board-sync @PA-WORKFLOW-PECOT_BOARD_SYNC-006-001
    Scenario: PR の同期の待機中に Issue を閉じると、PR の同期のチェックが成功になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 手動で開始した 3 件のボードの同期のうち、1 件が、実行中になっている
      And PR の作成で開始したボードの同期が、待機中になっている
      And その PR と無関係な Issue が、開いている
      When 利用者が、その Issue を閉じる
      Then PR の同期のチェックが、成功になる
      And Issue を閉じて開始した同期が、成功になる
      And 5 件の同期の実行時間が、互いに重ならない

    @system @PA-WORKFLOW-PECOT_BOARD_SYNC-006-002
    Scenario: PR の同期の待機中に別の PR を作成すると、2 件の PR の同期のチェックが成功になる
      Given 利用者のリポに、ボードの同期のワークフローがある
      And 手動で開始したボードの同期が、実行中になっている
      And PR の作成で開始したボードの同期が、待機中になっている
      When 利用者が、別の PR を作成する
      Then 先に作成した PR の同期のチェックが、成功になる
      And 別の PR の同期のチェックが、成功になる
