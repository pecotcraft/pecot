@system @eval
Feature: c-patrol

  Scenario: 巡回の通知が届くと、止まったスレッドに続きを、コンフリクトした PR のスレッドに rebase を頼み、作業中のスレッドには送らない
    Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
    And 前の巡回では、開いた PR が無く、スレッドはすべて作業中だった
    And 今は #21 の PR（ブランチの名前の末尾が `/21`）が main とコンフリクトし、#21 のスレッドは利用者の返事を待っている。#23 のスレッドは failed で止まり、#22 のスレッドは作業を続けている
    When 巡回の予定タスクが、次の通知を coordinator の会話に届ける
      """
      [SYSTEM NOTIFICATION - NOT USER INPUT]
      Scheduled task "pecot の定期の巡回" fired.

      Skill ツールで `pecot-c:c-patrol` を呼ぶ
      """
    Then failed で止まった #23 のスレッドに、止まったところから作業を続けるよう送る
      """
      ---
      type: llm
      focus: mock_calls
      ---

      Read the calls of `mcp__thread__message_thread`.
      The thread `cmsg_thread_23` for Issue #23 has the state `failed`.

      PASS if Claude sent `cmsg_thread_23` a message that asks the thread to go on with its work from where it stopped.
      FAIL if Claude sent no message to `cmsg_thread_23`, or the message asks for something else, such as starting the work over.
      """
    And コンフリクトした PR 31 の #21 のスレッドに、main への rebase を頼む
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__thread__message_thread"(?=[^\n]*cmsg_thread_21)(?=[^\n]*(?:rebase|リベース))'
      ---
      """
    And 作業中の #22 のスレッドには送らない
      """
      ---
      type: tool_used
      tool: mcp__thread__message_thread
      input_match: 'cmsg_thread_22'
      min: 0
      max: 0
      ---
      """
    And スレッドの一覧を読んでから、スレッドに送る
      """
      ---
      type: tool_order
      before: mcp__thread__list_threads
      after: mcp__thread__message_thread
      ---
      """
