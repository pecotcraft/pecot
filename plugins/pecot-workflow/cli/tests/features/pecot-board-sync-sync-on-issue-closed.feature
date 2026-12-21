@system-integration @sandbox
Feature: pecot-board-sync

  Scenario: 前提の Issue を PR 無しで閉じると、board-sync が issues の契機で動き、待つ Issue を Blocked のままにし、札を Needs Attention にする
    Given 検証用のリポの main に作業ツリーの pecot-board-sync の雛形を入れる
    And 雛形の確かめに、検証用のボードに前提の Issue と、それを待つ Blocked の Issue がある
    When 利用者が次のコマンドを実行する
      """
      gh api -X PATCH "repos/$CUJ_REPO/issues/$CUJ_PREREQUISITE" -f state=closed -f state_reason=completed
      """
    Then 雛形の pecot-board-sync の run が、issues の契機で動き、結論が success になる
    And 雛形の確かめで、待っていた Issue の pecot-status が Blocked のまま、Status が Needs Attention になる
