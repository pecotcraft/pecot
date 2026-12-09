@e2e
Feature: pecot-review

  Scenario: レビューの雛形を変える PR を作ると、レビューを飛ばし、Finish の step がコメント無しで成功する
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポの main に作業ツリーの pecot-review の雛形を入れる
    And 雛形の確かめに、レビューの雛形を変えるブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX レビューの雛形を変える" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
      """
    Then 雛形の pecot-review の run が、pull_request の契機で動き、結論が success になる
    And 雛形の pecot-review の run で、"Finish" の step が success になる
    And 雛形のレビューで、検証用の PR に ## Findings のコメントとレビューの停止のコメントが付かない
