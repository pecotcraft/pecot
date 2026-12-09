Feature: pecot-review

  Scenario: 指摘の出る変更で PR を作ると、レビューがインラインコメントと ## Findings を付け、ブランチは変えない
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポの main に作業ツリーの pecot-review の雛形を入れる
    And 雛形の確かめに、指摘の出る変更を載せたブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX 平均の計算を足す" -f head="$CUJ_BRANCH" -f base=main -f body="CUJ のテストの PR です。"
      """
    Then 雛形の pecot-review の run が、pull_request の契機で動き、結論が success になる
    And 雛形のレビューで、検証用の PR に claude[bot] のインラインコメントが付く
    And 雛形のレビューで、検証用の PR に github-actions[bot] の ## Findings のコメントが付く
    And 雛形のレビューで、検証用の PR のブランチの先頭が、PR を作った時の commit のまま変わらない
