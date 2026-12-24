@system-integration @github
Feature: pecot-review

  Scenario: 自前の App の変数があるリポで PR を作ると、レビューが ## Findings のコメントを github-actions[bot] で付ける
    Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
    And テスト環境のリポに変数 PECOT_WORKFLOW_APP_CLIENT_ID がある
    And 指摘の出る変更を載せたブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX 平均の計算を足す" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-review.yml のレビューで、検証用の PR に github-actions[bot] の ## Findings のコメントが付く

  Scenario: pecot-review.yml を変える PR を作ると、レビューを飛ばし、Finish の step がコメント無しで成功する
    Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
    And pecot-review.yml を変えるブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX pecot-review.yml を変える" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が success になる
    And pecot-review.yml の実行で、"Finish" の step が success になる
    And pecot-review.yml のレビューで、検証用の PR に ## Findings のコメントとレビューの停止のコメントが付かない

  Scenario: レビューの run を途中で取り消すと、上限の変数と合言葉を示す停止のコメントが 1 つ付く
    Given テスト環境のリポの main に、このブランチの pecot-review.yml をコミットする
    And 指摘の出る変更を載せたブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/pulls" -f title="$CUJ_PREFIX 平均の計算を足す" -f head="$CUJ_BRANCH" -f base=main -f body="シナリオのテストの PR です。" --jq .html_url && for i in $(seq 60); do id=$(gh run list -R "$CUJ_REPO" -w pecot-review.yml -b "$CUJ_BRANCH" -e pull_request -s in_progress -L 1 --json databaseId --jq ".[].databaseId"); [ -n "$id" ] && break; sleep 10; done && for i in $(seq 60); do gh run view "$id" -R "$CUJ_REPO" --json jobs --jq '.jobs[].steps[] | select(.name == "Review" and .status == "in_progress") | .name' | grep -q Review && break; sleep 5; done && sleep 5 && gh run cancel "$id" -R "$CUJ_REPO"
      """
    Then pecot-review.yml の実行が、pull_request の契機で動き、結論が cancelled になる
    And pecot-review.yml のレビューで、検証用の PR のレビューの停止のコメントが 1 つで、上限の変数と合言葉を含む
