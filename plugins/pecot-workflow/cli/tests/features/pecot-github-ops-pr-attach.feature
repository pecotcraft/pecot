@e2e
Feature: pecot-github-ops

  Scenario: 画像を一時ブランチに送って pr-attach を起動すると、PR の本文の画像の印が画像の URL に替わる
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-github-ops の雛形を入れる
    And 雛形の確かめに、画像の印を本文に持つ draft の PR がある
    When 利用者が次のコマンドを実行する
      """
      cd "$CUJ_CLONE" && id=$(node "$CUJ_PECOT_ROOT/plugins/pecot-workflow/skills/w-pr/scripts/push-ops-files.cjs" pr-attach "$CUJ_WORK/cuj-shot.png" | sed -n "s/^id=//p") && gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=pr-attach" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"pr\":$CUJ_PR,\"branch\":\"pecot-attach/$id\"}"
      """
    Then 雛形の github-ops の run が 1 件あり、どれも success で終わる
    And 雛形の github-ops の 1 件目の PECOT_RESULT で、ok の値が true になる
    And 雛形の github-ops の run で、attach の job だけが動く
    And 雛形の github-ops が、検証用の PR の本文の画像の印を画像の URL に替える
