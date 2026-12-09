Feature: pecot-review

  Scenario: レビュー済みの PR で再レビューを頼むと、eyes を付け、2 巡目の指摘の番号を 1 巡目の続きにする
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポの main に作業ツリーの pecot-review の雛形を入れる
    And 雛形の確かめに、指摘の出る変更を載せたブランチがある
    And 雛形の確かめに、1 度レビューを受けた PR がある
    When 利用者が次のコマンドを実行する
      """
      gh api "repos/$CUJ_REPO/issues/$CUJ_PR/comments" -f body="@pecotbot review"
      """
    Then 雛形の pecot-review の run が、issue_comment の契機で動き、結論が success になる
    And 雛形のレビューで、レビューを頼むコメントに eyes のリアクションが付く
    And 雛形のレビューで、2 巡目の ## Findings の新しい指摘の番号が、1 巡目の最大の番号の続きになる
