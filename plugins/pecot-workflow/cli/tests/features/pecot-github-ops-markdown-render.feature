@e2e
Feature: pecot-github-ops

  Scenario: Markdown を一時ブランチに送って markdown-render を起動すると、render の job だけが動き ok を返す
    Given 流す先に検証用のリポとボードを使う
    And 検証用のリポのブランチに作業ツリーの pecot-github-ops の雛形を入れる
    And 雛形の確かめに、描かせる Markdown のファイルが手元にある
    When 利用者が次のコマンドを実行する
      """
      cd "$CUJ_CLONE" && id=$(node "$CUJ_PECOT_ROOT/plugins/pecot-workflow/skills/w-pr/scripts/push-ops-files.cjs" markdown-render "$CUJ_WORK/render.md" | sed -n "s/^id=//p") && gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=markdown-render" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"branch\":\"pecot-render/$id\"}"
      """
    Then 雛形の github-ops の run が 1 件あり、どれも success で終わる
    And 雛形の github-ops の 1 件目の PECOT_RESULT で、ok の値が true になる
    And 雛形の github-ops の run で、render の job だけが動く
