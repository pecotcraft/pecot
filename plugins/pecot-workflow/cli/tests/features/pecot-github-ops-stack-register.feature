@system-integration @sandbox
Feature: pecot-github-ops

  Scenario: 親と子の PR で stack-register を 2 回起動すると、親と子の順のスタックが 1 つできて変わらない
    Given pecot-sandbox の新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    And 親と子の draft の PR がある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=stack-register" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"pr\":$CUJ_PR,\"parent_pr\":$CUJ_PARENT_PR}"
      for i in $(seq 90); do gh run list -R "$CUJ_REPO" -w pecot-github-ops.yml -s completed -L 50 --json displayTitle --jq ".[].displayTitle" | grep -q -- "$CUJ_REQUEST_ID-1$" && break; sleep 20; done
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=stack-register" -f "inputs[request_id]=$CUJ_REQUEST_ID-2" -f "inputs[params]={\"pr\":$CUJ_PR,\"parent_pr\":$CUJ_PARENT_PR}"
      """
    Then pecot-github-ops.yml の実行が 2 件あり、どれも success で終わる
    And pecot-github-ops.yml の実行で、github-token の job だけが動く
    And pecot-github-ops.yml の stack-register の 2 件の結果で、親と子の順のスタックが 1 つのまま変わらない
