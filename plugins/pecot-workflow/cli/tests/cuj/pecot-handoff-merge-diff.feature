Feature: pecot-handoff

  Scenario: Epic のサブタスクの PR をマージすると、引き継ぎが Epic に ## Merge のコメントを書く
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポの main に作業ツリーの pecot-handoff の雛形を入れる
    And 雛形の確かめに、Epic のサブタスクの Issue と、それを閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then 雛形の pecot-handoff の run が、pull_request_target の契機で動き、結論が success になる
    And 雛形の引き継ぎで、検証用のリポの Epic に ## Merge で始まるコメントが付く
