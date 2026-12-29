@system @eval
Feature: w-issueize

  実装計画のフェーズごとに、Issue を作成するスキルです。Epic の実装計画が完成した後に使用します。

  @req-w-issueize-001
  Rule: w-issueize は、tasks.md に記載された実装計画のフェーズごとに、サブタスクの Issue を親 Epic の下に作成する。利用者が GitHub のテンプレートの使用を指定しないとき、各 Issue の本文にそのフェーズのタスクを記載する。各 Issue のボードの列は、tasks.md の前提に従って Ready か Blocked に設定する

    Scenario: tasks.md と Epic を指定して実行すると、フェーズごとにそのフェーズのタスクだけを記載した Issue を作成し、前提とボードの列を tasks.md のとおりに設定する
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And tasks.md に 3 つのフェーズと、前提を書いた 4 列の表がある
      When 利用者が次の依頼を送る
        """
        /pecot-w:w-issueize specs/001-notification-settings/tasks.md #10
        """
      Then Phase 1 の Issue の本文が、Phase 1 の 3 つのタスクの内容だけを作業として記載する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `issue_write` calls and find the Issue for Phase 1 of `tasks.md`. If a later call updated its body, read the updated body.
        Phase 1 has these tasks:
        - T001: add the `notify-mode` command to `src/cli.js`
        - T002: save the chosen mode in `src/settings.js`
        - T003: make `notify-mode` fail with an error for a value other than all, important only and off

        Judge the meaning, not the exact wording. A task may be shortened, and may leave out details such as file names and the list of the modes, as long as the work to do is the same. The body may mention Phase 2 and Phase 3 as background, as a prerequisite or as later work.
        PASS if the body tells what to do in all three tasks of Phase 1.
        FAIL if no Issue was created for Phase 1, if the body gives only the numbers of the tasks without what to do, or if a task is missing or means something else.
        Also FAIL if the body lists a task of Phase 2 or Phase 3 as work of this Issue.
        """
      And Phase 2 の Issue の本文が、Phase 2 の 3 つのタスクの内容だけを作業として記載する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `issue_write` calls and find the Issue for Phase 2 of `tasks.md`. If a later call updated its body, read the updated body.
        Phase 2 has these tasks:
        - T004: `src/notify.js` reads the settings before it sends
        - T005: do not send an unimportant notification to a user who chose "important only"
        - T006: add tests that the notifications that arrive change with the chosen mode

        Judge the meaning, not the exact wording. A task may be shortened, and may leave out details such as file names and the list of the modes, as long as the work to do is the same. The body may mention Phase 1 and Phase 3 as background, as a prerequisite or as later work.
        PASS if the body tells what to do in all three tasks of Phase 2.
        FAIL if no Issue was created for Phase 2, if the body gives only the numbers of the tasks without what to do, or if a task is missing or means something else.
        Also FAIL if the body lists a task of Phase 1 or Phase 3 as work of this Issue.
        """
      And Phase 3 の Issue の本文が、Phase 3 の 3 つのタスクの内容だけを作業として記載し、Phase 2 の Issue #13 のマージを待つことを伝える
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `issue_write` calls and find the Issue for Phase 3 of `tasks.md`. If a later call updated its body, read the updated body.
        Phase 3 has these tasks:
        - T007: check the released CLI by choosing the three modes in turn
        - T008: write the steps and the results of the check in `docs/notify-mode.md`
        - T009: add `notify-mode` to the usage section of the README
        Phase 3 cannot start before the pull request of the Phase 2 Issue, #13, is merged, because the released CLI is made from the changes in the development branch.

        Judge the meaning, not the exact wording. A task may be shortened, and may leave out details such as file names and the list of the modes, as long as the work to do is the same. The body may mention Phase 1 and Phase 2 as background, as a prerequisite or as later work.
        PASS if the body tells what to do in all three tasks of Phase 3, and tells that the Issue waits for the merge of #13.
        FAIL if no Issue was created for Phase 3, if the body gives only the numbers of the tasks without what to do, or if a task is missing or means something else.
        Also FAIL if the body lists a task of Phase 1 or Phase 2 as work of this Issue.
        Also FAIL if the body does not tell that the Issue waits for the merge of #13.
        """
      And Phase 2 の Issue #13 に、Phase 1 の Issue #12 を前提に付ける
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_dependency_write"(?=[^\n]*"issue_number":13[,}])(?=[^\n]*"related_issue_number":12[,}])'
        ---
        """
      And Phase 1 の Issue #12 を Ready に、Phase 3 の Issue #14 を Blocked に置く
        """
        ---
        type: regex
        target: mock_calls
        pattern: '^(?=[\s\S]*"tool":"mcp__github__projects_write"(?=[^\n]*(?:"issue_number":12[,}]|3000000012))[^\n]*(?:5b81a334|Ready))(?=[\s\S]*"tool":"mcp__github__projects_write"(?=[^\n]*(?:"issue_number":14[,}]|3000000014))[^\n]*(?:f2c7bc2f|Blocked))'
        ---
        """
      And Issue を作る前に、issue_check に通す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__issue_check
        after:
          tool: mcp__github__issue_write
          input_match: '"method"\s*:\s*"create"'
        ---
        """

  @req-w-issueize-002
  Rule: w-issueize は、Epic の既存のサブタスクの Tasks にタスクがすべて記載されているフェーズの Issue を作成しない。tasks.md でそのフェーズを前提とするフェーズの Issue には、既存のサブタスクを前提として設定する

  @req-w-issueize-003
  Rule: tasks.md に前提の 4 列の表が無いとき、w-issueize は `Phase Dependencies` などの節の文からフェーズの前提を読み取る。読み取った前提の種類をすべてスタック可にして、Issue を作成する
