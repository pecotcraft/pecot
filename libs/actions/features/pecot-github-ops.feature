@system-integration @github
Feature: pecot-github-ops

  Scenario: 同じ名前のブランチがあるときに link-branch を起動すると、github-api の失敗と既にあることを返す
    Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
    And Issue と、その番号で終わる紐づけの無いブランチがある
    When 利用者が次のコマンドを実行する
      """
      gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=link-branch" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"issue\":$CUJ_ISSUE,\"branch\":\"$CUJ_BRANCH\"}"
      """
    Then pecot-github-ops.yml の実行が 1 件あり、どれも failure で終わる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、error.kind の値が github-api になる
    And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、error.message の値に "already exists" を含む

  @req-pecot-github-ops-001
  Rule: pecot-github-ops.yml は、pecot のスキルに必要な GitHub の操作のうち、公式の GitHub の MCP ではできないものを、スキルの代わりに実行する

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

  @req-pecot-github-ops-002
  Rule: pecot-github-ops.yml は、stack-register の操作を github-token の job だけで実行する

    Scenario: 親と子の PR で stack-register を 2 回起動すると、親と子の順のスタックが 1 つできて変わらない
      Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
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

  @req-pecot-github-ops-003
  Rule: pecot-github-ops.yml は、project-fields・project-view・project-link の操作を app の job だけで実行する。この job は、利用者の GitHub App のトークンを使用する

    Scenario: 使い捨てのボードに project-fields・project-view・project-link を起動すると、欄とビューが結果と同じになる
      Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
      And 題に接頭辞のある使い捨てのボードがある
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=project-fields" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={\"project\":$CUJ_PROJECT,\"changes\":[{\"action\":\"create\",\"name\":\"cuj-size\",\"options\":[{\"name\":\"S\"},{\"name\":\"M\"}]}]}"
        for i in $(seq 90); do gh run list -R "$CUJ_REPO" -w pecot-github-ops.yml -s completed -L 50 --json displayTitle --jq ".[].displayTitle" | grep -q -- "$CUJ_REQUEST_ID-1$" && break; sleep 20; done
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=project-view" -f "inputs[request_id]=$CUJ_REQUEST_ID-2" -f "inputs[params]={\"project\":$CUJ_PROJECT,\"name\":\"cuj-view\",\"column\":\"Status\",\"row\":\"cuj-size\"}"
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=project-link" -f "inputs[request_id]=$CUJ_REQUEST_ID-3" -f "inputs[params]={\"project\":$CUJ_PROJECT}"
        """
      Then pecot-github-ops.yml の実行が 3 件あり、どれも success で終わる
      And pecot-github-ops.yml の実行で、app の job だけが動く
      And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT の欄と選択肢が、使い捨てのボードの欄と同じになる
      And pecot-github-ops.yml の 2 件目の実行の PECOT_RESULT のビューが、使い捨てのボードにある
      And pecot-github-ops.yml の 3 件目の実行の PECOT_RESULT で、result.status の値が linked になる

  @req-pecot-github-ops-004
  Rule: pecot-github-ops.yml は、pr-attach の操作を attach の job だけで実行する。この job は、secret の PECOT_ATTACH_TOKEN に登録された fine-grained PAT を使用する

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

  @req-pecot-github-ops-005
  Rule: pecot-github-ops.yml は、repo-settings の操作で、リポの設定を変更しない

    Scenario: repo-settings を起動すると、ok を返し、テスト環境のリポの設定のずれが 0 件になる
      Given テスト環境のリポの新しいブランチに、このブランチの pecot-github-ops.yml をコミットする
      When 利用者が次のコマンドを実行する
        """
        gh api -X POST "repos/$CUJ_REPO/actions/workflows/pecot-github-ops.yml/dispatches" -f ref="$CUJ_REF" -f "inputs[operation]=repo-settings" -f "inputs[request_id]=$CUJ_REQUEST_ID-1" -f "inputs[params]={}"
        """
      Then pecot-github-ops.yml の実行が 1 件あり、どれも success で終わる
      And pecot-github-ops.yml の 1 件目の実行の PECOT_RESULT で、ok の値が true になる
      And Scenario の後に、sandbox-diff でテスト環境のリポの設定のずれが 0 件になる
