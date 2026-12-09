@e2e
Feature: pecot-github-ops

  Scenario: 使い捨てのボードに project-fields・project-view・project-link を起動すると、欄とビューが結果と同じになる
    Given 流す先に使い捨てのボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-github-ops の雛形を入れる
    And 雛形の確かめに、題に接頭辞のある使い捨てのボードがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=project-fields" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"project\":$CUJ_PROJECT,\"changes\":[{\"action\":\"create\",\"name\":\"cuj-size\",\"options\":[{\"name\":\"S\"},{\"name\":\"M\"}]}]}"
      for i in $(seq 90); do gh run list -R "$CUJ_REPO" -w pecot-github-ops.yml -s completed -L 50 --json displayTitle --jq ".[].displayTitle" | grep -q -- "$CUJ_REQUEST_ID-1$" && break; sleep 20; done
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=project-view" -f "inputs[request_id]=$CUJ_REQUEST_ID-2" -f "inputs[params]={\"project\":$CUJ_PROJECT,\"name\":\"cuj-view\",\"column\":\"Status\",\"row\":\"cuj-size\"}"
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=project-link" -f "inputs[request_id]=$CUJ_REQUEST_ID-3" -f "inputs[params]={\"project\":$CUJ_PROJECT}"
      """
    Then 雛形の github-ops の run が 3 件あり、どれも success で終わる
    And 雛形の github-ops の run で、app の job だけが動く
    And 雛形の github-ops の 1 件目の PECOT_RESULT の欄と選択肢が、使い捨てのボードの欄と同じになる
    And 雛形の github-ops の 2 件目の PECOT_RESULT のビューが、使い捨てのボードにある
    And 雛形の github-ops の 3 件目の PECOT_RESULT で、result.status の値が linked になる
