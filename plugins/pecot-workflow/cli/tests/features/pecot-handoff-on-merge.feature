@system-integration @sandbox
Feature: pecot-handoff

  Scenario: 同じリポのブランチの PR をマージすると、handoff の run が pull_request の契機で動き、成功する
    Given pecot-sandbox の main に、このブランチの pecot-handoff.yml をコミットする
    And pecot-sandbox にモデルの資格情報があり、main に pecot のプロジェクトの設定がある
    And pecot-sandbox に変数 PECOT_HANDOFF_ALLOWED_BOTS がある
    And 親の Epic の無い Issue と、それを閉じる PR がある
    When 利用者が次のコマンドを実行する
      """
      gh pr merge "$CUJ_PR" -R "$CUJ_REPO"
      """
    Then pecot-handoff.yml の実行が、pull_request の契機で動き、結論が success になる
