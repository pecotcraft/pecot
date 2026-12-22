@system-integration @sandbox
Feature: pecot-review

  Scenario: 自前の App の変数があるリポで PR を作ると、レビューが ## Findings のコメントを github-actions[bot] で付ける
    Given pecot-sandbox の main に、このブランチの pecot-review.yml をコミットする
    And pecot-sandbox に変数 PECOT_AGENT_APP_CLIENT_ID がある
    And 指摘の出る変更を載せたブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX 平均の計算を足す" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-review.yml のレビューで、検証用の PR に github-actions[bot] の ## Findings のコメントが付く
