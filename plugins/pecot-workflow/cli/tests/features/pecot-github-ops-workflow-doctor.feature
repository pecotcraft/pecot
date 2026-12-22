@system-integration @sandbox
Feature: pecot-github-ops

  Scenario: workflow-doctor を起動すると、pecot-sandbox の secret と variable がそろっていると返す
    Given pecot-sandbox の新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=workflow-doctor" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={}"
      """
    Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
    And pecot-github-ops.yml の実行で、app の job だけが動く
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、result.secrets.complete の値が true になる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、result.variables.complete の値が true になる
