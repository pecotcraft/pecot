@system-integration @sandbox
Feature: pecot-review

  Scenario: pecot-review.yml を変える PR を作ると、レビューを飛ばし、Finish の step がコメント無しで成功する
    Given pecot-sandbox の main に、このブランチの pecot-review.yml をコミットする
    And pecot-review.yml を変えるブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX pecot-review.yml を変える" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-review.yml の実行で、"Finish" の step が success になる
    And pecot-review.yml のレビューで、検証用の PR に ## Findings のコメントとレビューの停止のコメントが付かない
