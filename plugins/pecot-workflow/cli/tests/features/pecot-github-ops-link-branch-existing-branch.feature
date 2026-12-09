@e2e
Feature: pecot-github-ops

  Scenario: 同じ名前のブランチがあるときに link-branch を起動すると、github-api の失敗と既にあることを返す
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-github-ops の雛形を入れる
    And 雛形の確かめに、Issue と、その番号で終わる紐づけの無いブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=link-branch" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"issue\":$CUJ_ISSUE,\"branch\":\"$CUJ_BRANCH\"}"
      """
    Then 雛形の github-ops の run が 1 件あり、どれも failure で終わる
    And 雛形の github-ops の 1 件目の PECOT_RESULT で、error.kind の値が github-api になる
    And 雛形の github-ops の 1 件目の PECOT_RESULT で、error.message の値に "already exists" を含む
