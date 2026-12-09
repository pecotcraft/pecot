@e2e
Feature: pecot-github-ops

  Scenario: 親と子の PR で stack-register を 2 回起動すると、親と子の順のスタックが 1 つできて変わらない
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-github-ops の雛形を入れる
    And 雛形の確かめに、親と子の draft の PR がある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=stack-register" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"pr\":$CUJ_PR,\"parent_pr\":$CUJ_PARENT_PR}"
      for i in $(seq 90); do gh run list -R "$CUJ_REPO" -w pecot-github-ops.yml -s completed -L 50 --json displayTitle --jq ".[].displayTitle" | grep -q -- "$CUJ_REQUEST_ID-1$" && break; sleep 20; done
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=stack-register" -f "inputs[request_id]=$CUJ_REQUEST_ID-2" -f "inputs[params]={\"pr\":$CUJ_PR,\"parent_pr\":$CUJ_PARENT_PR}"
      """
    Then 雛形の github-ops の run が 2 件あり、どれも success で終わる
    And 雛形の github-ops の run で、github-token の job だけが動く
    And 雛形の github-ops の stack-register の 2 件の結果で、親と子の順のスタックが 1 つのまま変わらない
