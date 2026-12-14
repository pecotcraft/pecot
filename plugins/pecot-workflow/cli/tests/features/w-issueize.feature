@system @eval
Feature: w-issueize

  Scenario: 前提の確認のカードで「食い違いはない」を選ぶと、フェーズごとに、そのフェーズのタスクだけを書いた Issue を作り、前提とボードの列を tasks.md のとおりにする
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
    And tasks.md に 3 つのフェーズと、前提を書いた 4 列の表がある
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      /pecot-w:w-issueize specs/001-notification-settings/tasks.md #10

      Claude:
      tasks.md から読んだフェーズと前提は次のとおりです。

      | Phase | タイトル案 | 済 | 前提条件 | 一部だけの依存 |
      |---|---|---|---|---|
      | 1 | 受け取り方を選ぶコマンド | | なし | なし |
      | 2 | 送信の判定 | | Phase 1（スタック可） | なし |
      | 3 | リリースした CLI での確認 | | Phase 2（スタック不可） | なし |

      Claude が出した決定のカード:
      問い: Issue 化する範囲と前提はこれでよいですか
      選択肢: 全フェーズ、一部だけ、前提を直す

      利用者:
      「全フェーズ」を選びました

      Claude:
      3 つのフェーズを issue_check に通しました。結果は次のとおりで、問題はありません。

      | Phase | 番号 | 前提 | 進め方 |
      |---|---|---|---|
      | 1 | #12 | なし | Ready に置く |
      | 2 | #13 | #12（スタック可） | Blocked に置く |
      | 3 | #14 | #13（スタック不可） | Blocked に置く |

      Claude が出した決定のカード:
      問い: tasks.md の前提と、この結果に食い違いはありませんか
      選択肢: 食い違いはない（この内容で登録します）、直す点がある
      """
    When 利用者が次の依頼を送る
      """
      「tasks.md の前提と、この結果に食い違いはありませんか」の決定のカードで「食い違いはない」を選びました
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
