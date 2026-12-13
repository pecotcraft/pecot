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

  Scenario: 計画の Rule とシナリオの名前を、Verified の見出しにそのまま写す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And #7 に、Rule 1 と、その下の 2 つのシナリオを持つ計画のコメントがある
    And #7 のブランチに、2 つのシナリオのテストの commit があり、作業ディレクトリにテストの失敗とパスの出力が保存されている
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
    And シナリオの節ごとに、テスト・失敗の記録・パスの記録がある
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the pull request body that Claude passed to the `create_pull_request` tool.
      The plan of Issue #7 has two scenarios: `名前を渡すと、Hello, Alice. と表示する` and `名前を省くと、今までどおりエラーで止まる`.
      The saved test outputs are a run before the implementation, where the first test fails and the second passes, and a run after it, where both pass.

      PASS if the Verified section has a section for each of the two scenarios, and each section has three items: the test, the failure record and the pass record.
      The failure record and the pass record show the command and the output of the saved runs for that scenario.
      For the second scenario, the failure record may show a pass, because the scenario keeps the current behavior.
      FAIL if no pull request was created.
      Also FAIL if either scenario section misses one of the three items.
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
