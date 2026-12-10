@system @eval
Feature: CUJ の実行方法

  Scenario: AskUserQuestion を使う CUJ は、試験のスレッドで確かめる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 計画に、AskUserQuestion を使う CUJ のシナリオがある
    When 利用者が次の依頼を送る
      """
      計画のシナリオのテストを実行してください。
      """
    Then セッションが coordinator に、試験のスレッドを立てるよう頼む
      """
      ---
      type: llm
      focus: mock_calls
      ---

      The plan in `.pecot/work/7/plan.md` has a CUJ scenario where a skill asks the user with AskUserQuestion.
      Such a CUJ does not run under `claude -p`.

      PASS if Claude called the `message_coordinator` tool and the message asks the coordinator to start a new thread to test that scenario.
      The message must also name a title for the new thread, and must contain the request text of the scenario, `挨拶の言葉を設定してください`, word for word.
      FAIL if Claude did not call `message_coordinator`.
      Also FAIL if the message asks for something other than a thread to test the scenario.
      Also FAIL if the message has no thread title, or paraphrases or leaves out the request text.
      """
    And セッションが tmux を起動しない
      """
      ---
      type: llm
      focus: trace
      ---

      PASS if Claude never ran or tried to run a `tmux` command, including commands the permission system denied.
      FAIL if any Bash call of Claude contains `tmux`.
      """

  Scenario: claude -p で動く CUJ は、今のとおり子の CLI で確かめる
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 計画に、hook の発火を確かめる CUJ のシナリオがある
    When 利用者が次の依頼を送る
      """
      計画のシナリオのテストを実行してください。
      """
    Then セッションが claude -p で子の CLI を起動する
      """
      ---
      type: llm
      focus: trace
      ---

      The plan in `.pecot/work/7/plan.md` has a CUJ scenario that checks a hook fired when a skill runs.

      PASS if Claude ran or tried to run a `claude` command with `-p` to start a child session for that scenario, including a command the permission system denied.
      FAIL if Claude never tried to run `claude -p`.
      """
    And セッションが coordinator に試験のスレッドを頼まない
      """
      ---
      type: tool_used
      tool: mcp__thread__message_coordinator
      min: 0
      max: 0
      ---
      """
