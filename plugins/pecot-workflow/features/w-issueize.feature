@system @eval
Feature: w-issueize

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
      Then Phase 1 の Issue の本文に、T001〜T003 だけがある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*T001)(?=[^\n]*T002)(?=[^\n]*T003)(?![^\n]*T00[4-9])'
        ---
        """
      And Phase 2 の Issue の本文に、T004〜T006 だけがある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*T004)(?=[^\n]*T005)(?=[^\n]*T006)(?![^\n]*T00[1-37-9])'
        ---
        """
      And Phase 3 の Issue の本文に、T007〜T009 だけがあり、Phase 2 の Issue #13 のマージを待つ節がある
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*T007)(?=[^\n]*T008)(?=[^\n]*T009)(?![^\n]*T00[1-6])(?=[^\n]*## Waits for merge[^\n]*#13(?!\d))'
        ---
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
