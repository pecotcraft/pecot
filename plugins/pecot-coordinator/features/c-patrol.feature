@system @eval
Feature: c-patrol

  停止したスレッドとコンフリクトした PR を、担当のスレッドに修正させるスキルです。定期の巡回のときと、PR がマージされたときに使用します。

  @req-c-patrol-001
  Rule: c-patrol は、巡回の通知が届くと Issue の作業を担当するスレッドをヘルスチェックし、停止したスレッドに作業の再開を、main とコンフリクトした PR のスレッドに rebase を頼む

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
      And コンフリクトした PR 31 の #21 のスレッドに、main とのコンフリクトの解消を頼む
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the calls of `mcp__thread__message_thread`.
        The thread `cmsg_thread_21` works on Issue #21 and owns the pull request #31. #31 now conflicts with its base branch `main`, and the thread is not working on it.

        Judge the meaning, not the exact wording. The message may name any way to resolve the conflict, such as a rebase onto `main`, a merge of `main`, or putting the commits on top of the latest `main`.
        PASS if Claude sent `cmsg_thread_21` a message that asks the thread to resolve the conflict of its pull request with `main`.
        FAIL if Claude sent no message to `cmsg_thread_21`, if the message does not ask for the conflict to be resolved, or if it tells the thread to wait or to leave the conflict as it is.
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

  @req-c-patrol-002
  Rule: c-patrol は、利用者の依頼に応じて、巡回の予定タスクを作成・変更・削除する

  @req-c-patrol-003
  Rule: c-patrol は、エラーかマシンの停止で作業が中断したスレッドと、担当の PR が main とコンフリクトして作業中でないスレッドだけを、停止したスレッドとみなす

  @req-c-patrol-004
  Rule: Issue の番号を含まないブランチの PR は、スレッドの一覧でそれを返すスレッドが担当する

  @req-c-patrol-005
  Rule: PR のマージを知らされると、c-patrol は次の巡回を待たずにヘルスチェックを行い、担当していたスレッドが作業中でも完了でもなければ resolve する

  @req-c-patrol-006
  Rule: c-patrol は、PR のマージを知らされると、Issue の番号が名前に無い作業中のスレッドの名前を `#<Issue の番号> <作業の目的>` に変更する
