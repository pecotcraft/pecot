@system-integration @sandbox
Feature: pecot-github-ops

  Scenario: Markdown を一時ブランチに送って markdown-render を起動すると、render の job だけが動き ok を返す
    Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    And 描かせる Markdown のファイルが手元にある
    When 利用者が次のコマンドを実行する
      """
      cd "$CUJ_CLONE" && id=$(tr -dc a-z0-9 < /dev/urandom | head -c 8) && blob=$(git hash-object -w "$CUJ_WORK/render.md") && tree=$(printf "100644 blob %s\\trender.md\\n" "$blob" | git mktree) && commit=$(git commit-tree "$tree" -m "markdown-render $id [skip ci]") && git push -q origin "$commit:refs/heads/pecot-render/$id" && gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=markdown-render" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"branch\":\"pecot-render/$id\"}"
      """
    Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、ok の値が true になる
    And pecot-github-ops.yml の実行で、render の job だけが動く
