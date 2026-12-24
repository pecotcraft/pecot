@system-integration @github
Feature: pecot-review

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

  @req-pecot-review-001
  Rule: 利用者のリポに置いた `pecot-review.yml` は、PR が開かれたときと、下書きの PR がレビュー可能になったとき、w-review のスキルで PR の差分をレビューする。コードは変更せず、指摘を、該当の行へのコメントと指摘の一覧のコメントとして PR に投稿する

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

  @req-pecot-review-002
  Rule: PR が開かれたときや push されたとき、`pecot-review.yml` は fork のリポのブランチから開かれた PR と下書きの PR をレビューしない。変数 `PECOT_REVIEW_ALLOWED_BOTS` に名前の無い bot が開いた PR もレビューしない

  @req-pecot-review-003
  Rule: 書き込みの権限を持つ人が PR に `@pecotbot review` とコメントすると、`pecot-review.yml` はその PR をもう一度レビューする。語句は、コメントの全体か、直後に半角の空白か改行が続く形で書く。語句は、変数 `PECOT_REVIEW_TRIGGER_PHRASE` で変えられる

  @req-pecot-review-004
  Rule: PR のブランチに commit が push されたとき、`pecot-review.yml` は、bot が投稿した指摘の一覧かレビューの停止を知らせるコメントが PR に無いときだけレビューする

  @req-pecot-review-005
  Rule: もう一度レビューさせるコメントを受けても、`pecot-review.yml` は閉じた PR・下書きの PR・fork のリポのブランチから開かれた PR をレビューしない。PR の先頭の commit の日時がコメントより後の PR もレビューしない

  @req-pecot-review-006
  Rule: `pecot-review.yml` は、同じ PR のレビューを 1 つずつ順に実行し、待っているレビューを取り消さない
