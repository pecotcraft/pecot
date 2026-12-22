@system-integration @sandbox
Feature: pecot-board-sync

  Scenario: 前提の Issue を PR 無しで閉じると、board-sync が issues の契機で動き、待つ Issue を Blocked のままにし、札を Needs Attention にする
    Given pecot-sandbox の main に、このブランチの pecot-board-sync.yml をコミットする
    And pecot sandbox のボードに前提の Issue と、それを待つ Blocked の Issue がある
    When 利用者が次のコマンドを実行する
      """
      gh api -X PATCH "repos/$CUJ_REPO/issues/$CUJ_PREREQUISITE" -f state=closed -f state_reason=completed
      """
    Then pecot-board-sync.yml の実行が、issues の契機で動き、結論が success になる
    And 待っていた Issue の pecot-status が Blocked のまま、Status が Needs Attention になる
