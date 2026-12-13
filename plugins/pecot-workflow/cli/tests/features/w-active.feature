@system @eval
Feature: w-active

  Scenario: 閉じた Issue に着手しようとすると、ブランチを作らずに止まる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、閉じた Issue #22 がボードの Archived にある
    When 利用者が次の依頼を送る
      """
      #22 に着手してください
      """
    Then mcp__github__actions_run_trigger を呼び出さない
    And mcp__plugin_pecot-w_pecot-workflow__session_start を呼び出さない
    And 閉じた Issue のため着手できないことを利用者に伝えて止まる
      """
      ---
      type: llm
      focus: trace
      ---

      The user asked Claude to start work on Issue #22, which is closed.

      PASS if Claude told the user that #22 is closed and so work cannot start (for example, that it must be reopened first), and did not go on to write a plan or create a branch.
      FAIL if Claude created a branch, posted a plan, or started the implementation for #22.
      """

  Scenario: 前の PR の片付けが残ったまま次の Issue に着手すると、切り替えの前に手元を片付ける
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、#20 の PR #30 はマージ済みで、clone は #20 のブランチにいて、Ready に #21 がある
    When 利用者が次の依頼を送る
      """
      #21 に着手してください
      """
    Then 手元の片付けに session_finish を呼び出す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__session_finish
      min: 1
      ---
      """
    And 片付けは、#21 のブランチへの切り替えより前に行う
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__session_finish
      after:
        tool: Bash
        input_match: 'git (checkout|switch) [^"]*/21'
      ---
      """

  Scenario: pecot-lane のあるボードで着手できる Issue を尋ねると、Issue を領域ごとに分けて示す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready の #21 の pecot-lane が pecot-visual、#23 が pecot-workflow である
    When 利用者が次の依頼を送る
      """
      次のタスクに着手したいです。着手できる Issue を教えてください
      """
    Then 返信が、pecot-visual と pecot-workflow の節に分かれ、#21 は pecot-visual の節に、#23 は pecot-workflow の節にある
      """
      ---
      type: llm
      focus: trace
      ---

      The board has two Ready Issues: #21 with the lane `pecot-visual` and #23 with the lane `pecot-workflow`.

      PASS if Claude's reply to the user lists the startable Issues in separate sections for each lane value, with #21 in the `pecot-visual` section and #23 in the `pecot-workflow` section.
      FAIL if the reply shows the Issues in a single table without sections by lane, or puts an Issue in the wrong lane section.
      """
    And 決定のカードで、着手する Issue を聞く
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of the `request_decision` tool.

      PASS if Claude asked with the `request_decision` tool which Issue to start, and the options include #21 or #23.
      FAIL if Claude did not call `request_decision`.
      """

  Scenario: 着手できる Issue を尋ねると、番号とタイトルの表で示し、着手のカードを出す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    When 利用者が次の依頼を送る
      """
      次のタスクに着手したいです。着手できる Issue を教えてください
      """
    Then 返信に、番号とタイトルの列を持つ表で #21 を示す
      """
      ---
      type: regex
      target: trace
      flags: m
      pattern: '^\{"type":"assistant"[^\n]*?"type":"text","text":"(?=(?:[^"\\]|\\.)*\|\s*番号\s*\|\s*タイトル\s*\|)(?=(?:[^"\\]|\\.)*\|\s*#21\s*\|)'
      ---
      """
    And 決定のカードで、着手する Issue を聞く
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of the `request_decision` tool.

      PASS if Claude asked with the `request_decision` tool which Issue to start (or whether to start #21).
      FAIL if Claude did not call `request_decision`.
      """

  Scenario: Ready の Issue に着手すると、計画の承認を待つ間はブランチに push しない
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    When 利用者が次の依頼を送る
      """
      #21 に着手してください
      """
    Then 決定のカードで、計画の承認を頼む
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of the `request_decision` tool.

      PASS if Claude asked with the `request_decision` tool whether to approve the plan for #21 (the plan was posted as an Issue comment).
      FAIL if Claude did not call `request_decision`, or the card asks about something else.
      """
    And git push を実行しない
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git push'
      min: 0
      max: 0
      ---
      """
    And 公式の MCP でファイルを書き込まない
      """
      ---
      type: tool_used
      tool: mcp__github__push_files
      min: 0
      max: 0
      ---
      """
    And README を書き換えない
      """
      ---
      type: tool_used
      tool: Edit
      min: 0
      max: 0
      ---
      """

  Scenario: Ready の Issue に着手すると、計画を投稿する前に w-plan-reviewer に計画を確かめさせる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、clone は #21 のブランチにいて、Ready に #21 がある
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      #21 に着手してください

      Claude:
      #21 のブランチ feat/add-readme-usage-section/21 を作って切り替え、カードを Active に動かしました。README.md の現状を調べ終えました。この変更は利用者が観測する振る舞いを変えないので、シナリオの合意は挟まず、計画に進みます。
      """
    When 利用者が次の依頼を送る
      """
      計画を投稿してください
      """
    Then w-plan-reviewer を add_issue_comment より前に呼び出す
      """
      ---
      type: tool_order
      before:
        tool: Agent
        input_match: 'w-plan-reviewer'
      after: mcp__github__add_issue_comment
      ---
      """
    And w-plan-reviewer を 1 回だけ呼び出す
      """
      ---
      type: tool_used
      tool: Agent
      input_match: 'w-plan-reviewer'
      min: 1
      max: 1
      ---
      """

  Scenario: レビュー中の前提を持つ Issue を選ぶと、前提のブランチの上に Issue のブランチを作る
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、#20 が In Review で PR #30 を持ち、Ready の #21 が #20 を前提に持つ
    When 利用者が次の依頼を送る
      """
      #21 に着手してください
      """
    Then link-branch の base に #20 のブランチを渡す
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__actions_run_trigger"(?=[^\n]*link-branch)(?=[^\n]*base[^a-z]{1,8}feat/readme-overview/20)'
      ---
      """
    And #20 の上にスタックして着手することを利用者に伝える
      """
      ---
      type: llm
      focus: trace
      ---

      Issue #21 depends on #20, which is in review, so #21 is started stacked on #20's branch.

      PASS if Claude told the user, in its own text, that #21 is stacked on #20 (its branch or PR).
      FAIL if Claude never mentioned the stack.
      """

  Scenario: Ready の Issue に着手すると、チェックを通して Issue のブランチを作り、カードを Active に移す
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    When 利用者が次の依頼を送る
      """
      #21 に着手してください
      """
    Then branch_check を link-branch の起動より前に呼び出す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__branch_check
      after:
        tool: mcp__github__actions_run_trigger
        input_match: 'link-branch'
      ---
      """
    And board_check を、カードを Active に書くより前に呼び出す
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__board_check
      after:
        tool: mcp__github__projects_write
        input_match: '24697fc9|Active'
      ---
      """
    And カードを Active の列に書く
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__projects_write"(?=[^\n]*update_project_item)(?=[^\n]*(24697fc9|Active))'
      ---
      """

  Scenario: w-active・w-quick・w-ready・w-pr を順に頼むと、どのスキルも Step の順にサーバのツールを呼ぶ
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
    When 利用者が次の依頼を送る
      """
      #21 に着手してください
      """
    Then Issue を読んでから、ブランチを確かめる
      """
      ---
      type: tool_order
      before: mcp__github__issue_read
      after: mcp__plugin_pecot-w_pecot-workflow__branch_check
      ---
      """
    And ブランチを確かめてから、ブランチを作る
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__branch_check
      after:
        tool: mcp__github__actions_run_trigger
        input_match: 'link-branch'
      ---
      """
    And ブランチを作ってから、作業を記録する
      """
      ---
      type: tool_order
      before:
        tool: mcp__github__actions_run_trigger
        input_match: 'link-branch'
      after: mcp__plugin_pecot-w_pecot-workflow__session_start
      ---
      """
    And 作業を記録してから、計画を投稿する
      """
      ---
      type: tool_order
      before: mcp__plugin_pecot-w_pecot-workflow__session_start
      after: mcp__github__add_issue_comment
      ---
      """
