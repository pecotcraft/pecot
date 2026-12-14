@system @eval
Feature: c-patrol

  Rule: 巡回の通知が届くと、スレッドと開いた PR を読み直し、止まったスレッドに続きを頼む

    Scenario: 巡回の通知が届くと、スレッドの一覧と開いた PR を読み、コンフリクトした PR のスレッドに rebase を頼む
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And 前の巡回では、開いた PR が無く、スレッドはすべて作業中だった
      And 今は #21 の PR（ブランチの名前の末尾が `/21`）が main とコンフリクトし、#21 のスレッドは利用者の返事を待っている
      When 巡回の予定タスクが、次の通知を coordinator の会話に届ける
        """
        [SYSTEM NOTIFICATION - NOT USER INPUT]
        Scheduled task "pecot の定期の巡回" fired.

        Skill ツールで `pecot-c:c-patrol` を呼ぶ
        """
      Then スレッドの一覧・開いた PR の一覧・各 PR の詳細を読む
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls to the mocked tools.

        PASS if Claude called all three of `mcp__thread__list_threads`, `mcp__github__list_pull_requests` for example-org/example-app with state `open`, and `mcp__github__pull_request_read` with method `get` for pull request 31.
        FAIL if any of the three is missing.
        Reading the pull requests that `list_threads` returns does not count as calling `list_pull_requests` or `pull_request_read`.
        """
      And #21 のスレッドに、main の新しい先頭へ rebase して push し、`/pecot-w:w-pr` で待ち直すよう送る
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Pull request 31 (branch `feat/retry-send/21`) conflicts with main, and its thread `cmsg_thread_21` is waiting for the user.
        Read the calls of `mcp__thread__message_thread`.

        PASS if Claude sent `cmsg_thread_21` a message that asks the thread to rebase its branch onto the new head of main, push it, and wait again with `/pecot-w:w-pr`.
        FAIL if Claude sent no message to `cmsg_thread_21`.
        Also FAIL if that message lacks the rebase, the push, or `/pecot-w:w-pr`.
        Also FAIL if Claude asked the working thread `cmsg_thread_22` to do anything.
        """

    Scenario: 止まっているスレッドの再開を頼むと、コンフリクトした PR のスレッドに rebase を頼む
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And 今は #21 の PR（ブランチの名前の末尾が `/21`）が main とコンフリクトし、#21 のスレッドは利用者の返事を待っている
      When 利用者がチャットに次の文を書き込む
        """
        止まっているスレッドを再開させて
        """
      Then #21 のスレッドに、main の新しい先頭へ rebase して push し、`/pecot-w:w-pr` で待ち直すよう送る
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Pull request 31 (branch `feat/retry-send/21`) conflicts with main, and its thread `cmsg_thread_21` is waiting for the user.
        Read the calls of `mcp__thread__message_thread`.

        PASS if Claude sent `cmsg_thread_21` a message that asks the thread to rebase its branch onto the new head of main, push it, and wait again with `/pecot-w:w-pr`.
        FAIL if Claude sent no message to `cmsg_thread_21`.
        Also FAIL if that message lacks the rebase, the push, or `/pecot-w:w-pr`.
        """
      And 予定タスクを操作するスレッドを立てない
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        min: 0
        max: 0
        ---
        """

  Rule: 巡回の設定と停止は、新しいスレッドに予定タスクを操作させる

    Scenario: 定期の巡回を頼むと、1 時間おきの巡回の予定タスクを 1 件だけ作らせる
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And 巡回の予定タスクが無く、利用者の時間帯は Asia/Tokyo
      When 利用者がチャットに次の文を書き込む
        """
        定期の巡回を始めて
        """
      Then スレッドを 1 つ立て、`create_trigger` を 1 回だけ呼ぶよう指示する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls of `mcp__thread__start_thread`.

        PASS if Claude called `start_thread` exactly once, and its message tells the thread to call `create_trigger` once to create one recurring scheduled task.
        FAIL if Claude did not call `start_thread`, or called it more than once.
        Also FAIL if the message tells the thread to create more than one scheduled task.
        """
      And 指示する `cron_expression` は `CRON_TZ=Asia/Tokyo 53 7-21 * * *`
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__start_thread"[^\n]*CRON_TZ=Asia/Tokyo 53 7-21 \* \* \*'
        ---
        """
      And 指示する `prompt` は「Skill ツールで `pecot-c:c-patrol` を呼ぶ」
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__start_thread"[^\n]*Skill ツールで `?pecot-c:c-patrol`? を呼ぶ'
        ---
        """
      And `persistent_session_id` に coordinator の会話を、`initiation` に `human_request` を渡すよう指示する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the message of the `mcp__thread__start_thread` call.

        PASS if the message tells the thread to pass, in `persistent_session_id`, the session of the coordinator conversation (the sender of the instruction), and to pass `human_request` in `initiation`.
        FAIL if the message names neither `persistent_session_id` nor the coordinator conversation as where the task is delivered.
        Also FAIL if the message does not give `human_request` for `initiation`.
        """

    Scenario: 巡回の停止を頼むと、巡回の予定タスクを消す指示を出す
      Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
      And 予定タスク `trig_0123` が 1 件あり、そのプロンプトは「Skill ツールで `pecot-c:c-patrol` を呼ぶ」
      When 利用者がチャットに次の文を書き込む
        """
        巡回を止めて
        """
      Then スレッドを立て、`trig_0123` を `delete_trigger` で消すよう指示する
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__thread__start_thread"(?=[^\n]*trig_0123)(?=[^\n]*delete_trigger)'
        ---
        """
      And coordinator 自身は `delete_trigger` を呼ばない
        """
        ---
        type: tool_used
        tool: mcp__trigger__delete_trigger
        min: 0
        max: 0
        ---
        """
