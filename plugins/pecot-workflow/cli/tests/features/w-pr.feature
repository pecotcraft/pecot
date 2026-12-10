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
