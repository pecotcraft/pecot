@e2e
Feature: pecot-github-ops

  Scenario: workflow-doctor を起動すると、検証用のリポの secret と variable がそろっていると返す
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-github-ops の雛形を入れる
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=workflow-doctor" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={}"
      """
    Then 雛形の github-ops の run が 1 件あり、どれも success で終わる
    And 雛形の github-ops の run で、app の job だけが動く
    And 雛形の github-ops の 1 件目の PECOT_RESULT で、result.secrets.complete の値が true になる
    And 雛形の github-ops の 1 件目の PECOT_RESULT で、result.variables.complete の値が true になる
