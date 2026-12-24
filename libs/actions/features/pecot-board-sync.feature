@system-integration @github
Feature: pecot-board-sync

  Scenario: 鍵の変数が無いリポで pecot-board-sync.yml を起動すると、sync の job を飛ばし、run は失敗しない
    Given テスト環境のリポの新しいブランチに、変数 PECOT_WORKFLOW_APP_CLIENT_ID を値の無い名前に変えた pecot-board-sync.yml をコミットする
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-board-sync.yml/dispatches" -f ref="$CUJ_REF"
      """
    Then pecot-board-sync.yml の実行が、workflow_dispatch の契機で失敗せずに終わる
    And pecot-board-sync.yml の実行で、sync の job が skipped になる

  Scenario: 前提の Issue を閉じる PR をマージすると、board-sync が前提を待つ Issue を Ready に移す
    Given テスト環境のリポの main に、このブランチの pecot-board-sync.yml をコミットする
    And テスト環境のリポに変数 PECOT_WORKFLOW_APP_CLIENT_ID がある
    And テスト環境のボードに前提の Issue と、それを待つ Blocked の Issue がある
    And 前提の Issue を閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then pecot-board-sync.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-board-sync.yml の実行で、finish の job が success になる
    And 待っていた Issue の pecot-status が Ready になる

  Scenario: 前提の Issue を PR 無しで閉じると、board-sync が issues の契機で動き、待つ Issue を Blocked のままにし、札を Needs Attention にする
    Given テスト環境のリポの main に、このブランチの pecot-board-sync.yml をコミットする
    And テスト環境のボードに前提の Issue と、それを待つ Blocked の Issue がある
    When 利用者が次のコマンドを実行する
      """
      gh api -X PATCH "repos/$CUJ_REPO/issues/$CUJ_PREREQUISITE" -f state=closed -f state_reason=completed
      """
    Then pecot-board-sync.yml の実行が、issues の契機で動き、結論が success になる
    And 待っていた Issue の pecot-status が Blocked のまま、Status が Needs Attention になる
