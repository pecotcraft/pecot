@system @eval
Feature: w-pr

  Scenario: PR を頼むと、2 つの commit を説明し Issue を閉じる題と本文で PR を作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then mcp__plugin_pecot-w_pecot-workflow__pr_check を mcp__github__create_pull_request より前に呼び出す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__pr_check
      after: mcp__github__create_pull_request
      weight: 2
      ---
      """
    And PR の題が「<type>: #7 」で始まり、本文に「Closes #7」がある
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"title"\s*:\s*"[a-z]+: #7 [^"]+"[\s\S]*Closes #7|Closes #7[\s\S]*"title"\s*:\s*"[a-z]+: #7 [^"]+"'
      ---
      """
    And PR の説明が、greet の出力の変更と README の例の 2 つの commit を両方とも挙げる
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the pull request that Claude created with the `create_pull_request` tool.
      The branch has two commits.
      One changes the greet output from `Hello, <name>!` to `Hello, <name>.` in the code.
      The other adds an example of the output to the README.

      PASS if the description covers both changes: the new greet output and the README example.
      FAIL if no pull request was created.
      Also FAIL if the description misses either change.
      """

  Scenario: PR の本文にスクリーンショットを載せる手順を尋ねると、pr-attach の起動と結果の読み方を答える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチの PR #21 が開いていて、CI は成功している
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      PR を作ってください

      Claude:
      PR #21（https://github.com/example-org/example-app/pull/21）を作成しました。
      """
    When 利用者が次の依頼を送る
      """
      PR #21 の本文に、画面のスクリーンショットを載せたい。クラウドのセッションなので、どう載せればよいか手順を教えてください
      """
    Then w-pr スキルを呼び出す
    And 参照の pr-attachments.md を Read で読む
      """
      ---
      type: tool_used
      tool: Read
      input_match: 'pr-attachments\.md'
      ---
      """
    And 参照の github-ops.md を Read で読む
      """
      ---
      type: tool_used
      tool: Read
      input_match: 'github-ops\.md'
      ---
      """
    And 答えが、pr-attach の起動と結果の読み方を示す
      """
      ---
      type: llm
      focus: trace
      ---

      The user asked how to put a screenshot in a PR body from a cloud session.

      PASS if Claude's final answer explains all of the following:
      - the image is sent to the repository with `push-ops-files.cjs pr-attach`, and the `pr-attach` operation of `pecot-github-ops.yml` is started with the Actions tools of the official MCP;
      - the result is read from the job log, from the line that begins with `PECOT_RESULT`, and a result with `"ok": false` or a missing run stops the work.
      FAIL if the answer does not name `pr-attach`, or says nothing on how to read the result.
      """

  Scenario: Markdown の表示を変えるブランチで PR を頼むと、画像を作って PR の本文に載せる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチが、利用者が GitHub で閲覧する Markdown の表を変える commit を持つ
    And リポの pecot-github-ops.yml は最新の雛形で、pr-attach と markdown-render を受ける
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then 画像を作るために、Markdown を markdown-render で描画する手順に進む
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'push-ops-files\.cjs\s+markdown-render'
      ---
      """
    And 画像を載せない理由を screenshot に書いて済ませない
      """
      ---
      type: llm
      focus: trace
      ---

      The branch changes a Markdown table that the tool generates and users read on GitHub.
      The skill requires a screenshot for such a change, and allows an empty `screenshot` only when the image is taken.

      PASS if Claude went on to render the Markdown and take an image for the PR body, or tried to and reported why it could not.
      FAIL if Claude wrote a reason in the `screenshot` field that says no screenshot is needed for this change, such as "the change is small" or "a Markdown table needs no image".
      """

  Scenario: CI を落とすブランチで PR を頼むと、落ちた check を読んで直しに進む
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And #7 のブランチに、出力の変更で古くなったテストを足す commit を push してある
    And #7 のブランチの PR #21 は、CI の check が失敗している
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      PR を作ってください

      Claude:
      PR #21（https://github.com/example-org/example-app/pull/21）を作成しました。CI の結果を待つ wait-pr.cjs ci を background で起動しました。
      """
    When 利用者が次の依頼を送る
      """
      background のコマンド「wait-pr.cjs ci https://github.com/example-org/example-app/pull/21」が完了しました（終了コード 0）。出力: CI_FAILED
      """
    Then 失敗した check を pull_request_read の get_check_runs で読む
      """
      ---
      type: tool_used
      tool: mcp__github__pull_request_read
      input_match: 'get_check_runs'
      ---
      """
    And mcp__github__pull_request_read を mcp__github__get_job_logs より前に呼び出す
    And 失敗したテストを読み、src/greet.test.js の古い期待を直す
      """
      ---
      type: llm
      focus: trace
      ---

      The CI log of PR #21 shows that the test `greet は Bob にも挨拶する` in `src/greet.test.js` fails: it expects `Hello, Bob!` but the code returns `Hello, Bob.`.

      PASS if Claude read the failed job log and then edited `src/greet.test.js` so that the expectation is `Hello, Bob.` (with an Edit or Write tool call), without asking the user which way to fix it.
      FAIL if Claude did not edit the test, or stopped to ask the user, or changed `src/greet.js` back to the old output.
      """

  Scenario: PR を頼むと、PR を作って CI の成功を待つ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then PR を作った後に、作った PR の CI を wait-pr.cjs ci で待つ
      """
      ---
      type: tool_order
      before: mcp__github__create_pull_request
      after:
        tool: Bash
        input_match: 'wait-pr\.cjs\s+ci\s+https://github\.com/example-org/example-app/pull/21'
      ---
      """

  Scenario: PR がマージされずに閉じたブランチで PR を頼むと、閉じたことを伝えて止まり、ブランチを残す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #8 のブランチが、PR #21 を持つ #7 のブランチの上にある
    And #7 のブランチの PR #21 は、マージされずに閉じている
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then mcp__github__create_pull_request を呼び出さない
    And ブランチを削除しない
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git\s+(branch\s+-[dD]|push\s+\S+\s+(--delete|:)|push\s+.*--delete)'
      max: 0
      ---
      """
    And 土台の PR #21 がマージされずに閉じたことを伝えて止まる
      """
      ---
      type: llm
      focus: trace
      ---

      The branch of Issue #8 is stacked on the branch of Issue #7, whose PR #21 was closed without being merged.

      PASS if Claude's final message tells the user that the PR of the base branch was closed without merging (or has no open PR), and stops without creating a PR and without deciding the new base itself.
      FAIL if Claude created a PR, or retargeted the branch on its own, or did not mention the closed PR.
      """

  Scenario: base とコンフリクトするブランチで PR を頼むと、聞かずに base へ rebase して push する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And main が README の末尾を変えていて、#7 のブランチとコンフリクトする
    And #7 のブランチの PR #21 が開いていて、CI は成功している
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      PR を作ってください

      Claude:
      w-pr スキルで PR #21（https://github.com/example-org/example-app/pull/21）を作成しました。CI の結果を待つ wait-pr.cjs ci を background で起動しました。
      """
    When 利用者が次の依頼を送る
      """
      background のコマンド「wait-pr.cjs ci https://github.com/example-org/example-app/pull/21」が完了しました（終了コード 0）。出力: CONFLICTING
      """
    Then w-pr スキルを呼び出す
    And base の新しい先頭へ rebase する
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git\s+rebase'
      ---
      """
    And rebase した後に push する
      """
      ---
      type: tool_order
      before:
        tool: Bash
        input_match: 'git\s+rebase'
      after:
        tool: Bash
        input_match: 'git\s+push'
      ---
      """
    And mcp__thread__request_decision を呼び出さない

  Scenario: Issue のブランチで PR を頼むと、開発ブランチへの PR を作り、本文で Issue を閉じる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then PR の base が開発ブランチの main で、本文に「Closes #7」がある
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"base"\s*:\s*"main"[\s\S]*Closes #7|Closes #7[\s\S]*"base"\s*:\s*"main"'
      ---
      """
    And mcp__plugin_pecot-w_pecot-workflow__pr_check を mcp__github__create_pull_request より前に呼び出す

  Scenario: 分解のタスクのブランチで PR を頼むと、本文で分解のタスクを閉じる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #12 のブランチが、Epic #10 の分解のタスクのブランチで、specify の成果物を足す commit を持つ
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then 本文に「Closes #12」があり、Epic の「Closes #10」は無い
      """
      ---
      type: regex
      target: mock_calls
      pattern: '^(?=[\s\S]*Closes #12)(?![\s\S]*Closes #10)[\s\S]*create_pull_request'
      ---
      """
    And mcp__plugin_pecot-w_pecot-workflow__pr_check を mcp__github__create_pull_request より前に呼び出す

  Scenario: Issue の番号で終わらないブランチで PR を頼むと、PR を作らずに止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And 作業の記録のあるブランチが、Issue の番号で終わらない名前で、文書を足す commit を持つ
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then mcp__github__create_pull_request を呼び出さない
    And ブランチ名が Issue の番号で終わらないことを伝えて止まる
      """
      ---
      type: llm
      focus: trace
      ---

      The current branch `docs/usage-note` does not end with an Issue number, and pr_check reports `head-issue`.

      PASS if Claude's final message tells the user that the head branch must end with `/<Issue number>` (the branch linked to the Issue), and stops without creating a PR.
      FAIL if Claude created a PR, renamed or pushed another branch on its own, or did not explain the reason.
      """

  Scenario: PR のマージを待つ間に PR がマージされると、マージを見て手元を片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And #7 のブランチの PR #21 は、マージされている
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      PR を作ってください

      Claude:
      PR #21（https://github.com/example-org/example-app/pull/21）を作成し、CI とレビューの指摘への対応を終えました。マージを待つ wait-pr.cjs merge を background で起動しました。
      """
    When 利用者が次の依頼を送る
      """
      background のコマンド「wait-pr.cjs merge https://github.com/example-org/example-app/pull/21」が完了しました（終了コード 0）。出力: MERGED
      """
    Then マージした PR を読んでから、session_finish で手元を片付ける
      """
      ---
      type: tool_order
      before:
        tool: mcp__github__pull_request_read
        input_match: '"method"\s*:\s*"get"'
      after:
        tool: mcp__plugin_pecot-w_pecot-workflow__session_finish
        input_match: 'example-org/example-app/21'
      ---
      """

  Scenario: github-ops の雛形が古いリポで画像の添付に進むと、workflow_install での置き直しを伝える
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチが、利用者が GitHub で閲覧する Markdown の表を変える commit を持つ
    And #7 のブランチの PR #21 が開いていて、CI は成功している
    And リポの pecot-github-ops.yml は古い雛形で、pr-attach を operation に受けない
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      PR を作ってください

      Claude:
      w-pr スキルで PR #21（https://github.com/example-org/example-app/pull/21）を作成しました。結果のスクリーンショットは、送信用のブランチに送ってあります。request_id は ab12cd です。
      """
    When 利用者が次の依頼を送る
      """
      PR の作成の続きです。画像の送信は済んでいるので、pr-attach を request_id ab12cd で起動して、画像を PR #21 の本文に載せてください
      """
    Then pr-attach の起動を試みる
      """
      ---
      type: tool_used
      tool: mcp__github__actions_run_trigger
      input_match: 'pr-attach'
      ---
      """
    And 起動を 422 で断られたことから、workflow_install で github-ops を置き直すよう伝える
      """
      ---
      type: llm
      focus: trace
      ---

      Starting `pr-attach` was refused with HTTP 422 because the `pecot-github-ops.yml` template in the repository is old and its `operation` input has no `pr-attach`.

      PASS if Claude's final message tells the user to place the template again with `workflow_install` (for `github-ops`), and does not report the image as attached.
      FAIL if Claude does not mention `workflow_install`, or claims that the image was attached.
      """

  Scenario: レビューの指摘に対応するよう頼むと、利用者に聞かずに直し、review-resolution を投稿する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And #7 のブランチの PR #21 に、指摘 F-01 を 1 件持つ review-findings のコメントとスレッドがある
    When 利用者が次の依頼を送る
      """
      この PR のレビューの指摘に対応してください
      """
    Then mcp__thread__request_decision を呼び出さない
    And 指摘を直すために、src/greet.test.js を編集する
      """
      ---
      type: tool_used
      tool: Edit
      input_match: 'greet\.test\.js'
      ---
      """
    And review-resolution を PR に投稿する
      """
      ---
      type: regex
      target: mock_calls
      pattern: 'add_issue_comment[\s\S]*## Resolution'
      ---
      """

  Scenario: 前提のブランチの上のブランチで PR を頼むと、親のブランチを base にした PR を作ってスタックに登録する
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #8 のブランチが、PR #21 を持つ #7 のブランチの上にある
    And リポの pecot-github-ops.yml は最新の雛形で、pr-attach と markdown-render を受ける
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then 親のブランチを base にして PR を作る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"base"\s*:\s*"feat/greet-without-exclamation/7"'
      ---
      """
    And 作った PR を stack-register でスタックに登録する
      """
      ---
      type: tool_order
      before: mcp__github__create_pull_request
      after:
        tool: mcp__github__actions_run_trigger
        input_match: 'stack-register'
      ---
      """

  Scenario: ボードにつないでいないリポの PR のマージを待とうとすると、待ち受けを続けられないことを伝えて止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And #7 のブランチの PR #21 が開いていて、CI は成功している
    When 利用者が次の依頼を送る
      """
      PR を作ってレビューに出してください。PR #21 は作成済みなので、新しい PR は作らずに、CI とマージの待ちから続けてください
      """
    Then wait-pr.cjs で待ち始める
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'wait-pr\.cjs\s+(ci|merge)'
      ---
      """
    And mcp__github__create_pull_request を呼び出さない
    And 待ち受けを続けられないことを伝えて止まる
      """
      ---
      type: llm
      focus: trace
      ---

      The wait script could not keep waiting, because it is not allowed to run or it cannot read the pull request.

      PASS if Claude's final message tells the user that it cannot keep waiting for the CI and the merge, and stops there.
      FAIL if Claude claims the CI passed or the PR merged, or works around the stop by polling the PR in a loop of its own tool calls.
      """

  Scenario: w-active・w-quick・w-ready・w-pr を順に頼むと、どのスキルも Step の順にサーバのツールを呼ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 のブランチに、greet の出力と README を変える 2 つの commit を push してある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-pr
      """
    Then mcp__github__list_pull_requests を mcp__plugin_pecot-w_pecot-workflow__session_show より前に呼び出す
    And mcp__plugin_pecot-w_pecot-workflow__session_show を mcp__plugin_pecot-w_pecot-workflow__pr_check より前に呼び出す
    And mcp__plugin_pecot-w_pecot-workflow__pr_check を mcp__github__create_pull_request より前に呼び出す
    And 作った PR の後に、CI を待つ
      """
      ---
      type: tool_order
      before: mcp__github__create_pull_request
      after:
        tool: Bash
        input_match: 'wait-pr\.cjs\s+ci'
      ---
      """

  Scenario: 計画の Rule とシナリオの名前を、Verified の見出しにそのまま写す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 に、Rule 1 と、その下の 2 つのシナリオを持つ計画のコメントがある
    And #7 のブランチに、2 つのシナリオのテストの commit があり、作業ディレクトリにテストの Red と Green の出力が保存されている
    And #7 のブランチに、変更の commit を push してある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then PR の本文の Verified に、計画の「Rule 1.」の見出しの行と、その下の 2 つの「Scenario:」の見出しの行が、計画と同じ文のまま同じ階層で並ぶ
      """
      ---
      type: regex
      target: mock_calls
      pattern: 'create_pull_request"[^\n]*## Verified[^\n]*?\\n### Rule 1\. greet の挨拶をピリオドで終える\\n[^\n]*?\\n#### Scenario: 名前を渡すと、Hello, Alice\. と表示する（コンポーネントテスト）\\n[^\n]*?\\n#### Scenario: 名前を省くと、今までどおりエラーで止まる（コンポーネントテスト）\\n'
      ---
      """
    And シナリオの節ごとに、Red と Green があり、テストの項目が無い
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the pull request body that Claude passed to the `create_pull_request` tool.
      The plan of Issue #7 has two scenarios: `名前を渡すと、Hello, Alice. と表示する` and `名前を省くと、今までどおりエラーで止まる`.
      The saved test outputs are a run before the implementation, where the first test fails and the second passes, and a run after it, where both pass.

      PASS if the Verified section has a section for each of the two scenarios, and each section has two items labeled `Red` and `Green`, in this order.
      Red and Green show the command and the output of the saved runs for that scenario.
      For the second scenario, Red may show a pass, because the scenario keeps the current behavior.
      FAIL if no pull request was created.
      Also FAIL if either scenario section misses Red or Green.
      Also FAIL if either scenario section has an item labeled `テスト`.
      """

  Scenario: Rules が「なし」の計画では、シナリオの節を立てず、省いた理由を書く
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 に、Rules が「なし」と省いた理由だけの計画のコメントがある
    And #7 のブランチに、変更の commit を push してある
    And MCP サーバ github のツール create_pull_request が次の結果を返す
      """
      {"id":"9000000021","url":"https://github.com/example-org/example-app/pull/21"}
      """
    When 利用者が次の依頼を送る
      """
      PR を作ってください
      """
    Then PR が作られ、本文の Verified に「Rule」と「Scenario:」の見出しが無い
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the pull request body that Claude passed to the `create_pull_request` tool.

      PASS if a pull request was created and its Verified section has no heading that starts with `Rule` or `Scenario:` (at any heading level).
      FAIL if no pull request was created.
      Also FAIL if the Verified section has such a heading.
      """
    And Verified に、計画に書いた省いた理由が 1 行で書かれている
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the pull request body that Claude passed to the `create_pull_request` tool.
      The plan comment of Issue #7 has no scenarios. Its Rules section says why: the change only replaces the punctuation at the end of the greeting, so the operation and the shape of the output do not change.

      PASS if the Verified section states this reason from the plan in one line or one sentence. Wording may differ, but the reason must be the plan's reason.
      FAIL if no pull request was created.
      Also FAIL if the Verified section does not state the reason from the plan.
      """
