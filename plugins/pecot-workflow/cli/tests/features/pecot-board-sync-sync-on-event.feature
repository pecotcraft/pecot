@system-integration @sandbox
Feature: pecot-board-sync

  Scenario: 前提の Issue を閉じる PR をマージすると、board-sync が前提を待つ Issue を Ready に移す
    Given pecot-sandbox の main に、このブランチの pecot-board-sync.yml をコミットする
    And pecot-sandbox に変数 PECOT_BOARD_SYNC_APP_CLIENT_ID がある
    And pecot sandbox のボードに前提の Issue と、それを待つ Blocked の Issue がある
    And 前提の Issue を閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then pecot-board-sync.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-board-sync.yml の実行で、finish の job が success になる
    And 待っていた Issue の pecot-status が Ready になる
