@system-integration @sandbox
Feature: pecot-handoff

  Scenario: 同じリポのブランチの PR をマージすると、handoff の run が pull_request の契機で動き、成功する
    Given 検証用のリポの main に作業ツリーの pecot-handoff の雛形を入れる
    And 雛形の確かめに、検証用のリポにモデルの資格情報があり、main に pecot のプロジェクトの設定がある
    And 雛形の確かめに、検証用のリポの変数 PECOT_HANDOFF_ALLOWED_BOTS が置いてある
    And 雛形の確かめに、親の Epic の無い Issue と、それを閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then 雛形の pecot-handoff の run が、pull_request の契機で動き、結論が success になる
