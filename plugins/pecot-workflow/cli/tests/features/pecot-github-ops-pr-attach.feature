@system-integration @sandbox
Feature: pecot-github-ops

  Scenario: 画像を一時ブランチに送って pr-attach を起動すると、PR の本文の画像の印が画像の URL に替わる
    Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    And 画像の印を本文に持つ draft の PR がある
    When 利用者が次のコマンドを実行する
      """
      cd "$CUJ_CLONE" && id=$(tr -dc a-z0-9 < /dev/urandom | head -c 8) && blob=$(git hash-object -w "$CUJ_WORK/cuj-shot.png") && tree=$(printf "100644 blob %s\\tcuj-shot.png\\n" "$blob" | git mktree) && commit=$(git commit-tree "$tree" -m "pr-attach $id [skip ci]") && git push -q origin "$commit:refs/heads/pecot-attach/$id" && gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=pr-attach" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"pr\":$CUJ_PR,\"branch\":\"pecot-attach/$id\"}"
      """
    Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、ok の値が true になる
    And pecot-github-ops.yml の実行で、attach の job だけが動く
    And pecot-github-ops.yml が、検証用の PR の本文の画像の印を画像の URL に替える
