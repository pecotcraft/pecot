@system-integration @sandbox
Feature: pecot-github-ops

  Scenario: 同じ名前のブランチがあるときに link-branch を起動すると、github-api の失敗と既にあることを返す
    Given pecot-sandbox の新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    And Issue と、その番号で終わる紐づけの無いブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=link-branch" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"issue\":$CUJ_ISSUE,\"branch\":\"$CUJ_BRANCH\"}"
      """
    Then pecot-github-ops.yml の実行が 1 件あり、どれも failure で終わる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、error.kind の値が github-api になる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、error.message の値に "already exists" を含む
