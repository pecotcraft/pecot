Feature: pecot-handoff

  Scenario: 親と後続の無い Issue の PR をマージすると、引き継ぎはどこにもコメントを書かない
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポの main に作業ツリーの pecot-handoff の雛形を入れる
    And 雛形の確かめに、親の無い Issue と、それを閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then 雛形の pecot-handoff の run が、pull_request_target の契機で動き、結論が success になる
    And 雛形の引き継ぎで、閉じた Issue と PR に ## Merge と ## Notice のコメントが付かない
