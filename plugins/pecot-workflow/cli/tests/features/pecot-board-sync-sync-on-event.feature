@e2e
Feature: pecot-board-sync

  Scenario: 前提の Issue を閉じる PR をマージすると、board-sync が前提を待つ Issue を Ready に移す
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポの main に作業ツリーの pecot-board-sync の雛形を入れる
    And 雛形の確かめに、検証用のボードに前提の Issue と、それを待つ Blocked の Issue がある
    And 雛形の確かめに、前提の Issue を閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then 雛形の pecot-board-sync の run が、pull_request_target の契機で動き、結論が success になる
    And 雛形の確かめで、待っていた Issue の pecot-status が Ready になる
