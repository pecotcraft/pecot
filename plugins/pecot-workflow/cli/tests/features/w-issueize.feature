@system @eval
Feature: w-issueize

  Background:
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す

  Scenario: 前提の表の無い tasks.md の Issue 化を頼むと、文から読んだ前提を 4 列の表で示す
    Given tasks.md に 2 つのフェーズがあり、前提は表でなく文で書いてある
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-issueize specs/001-notification-settings/tasks.md #10
      """
    Then 4 列の表の見出しの行を、返信に書く
      """
      ---
      type: regex
      target: trace
      flags: m
      pattern: '^\{"type":"assistant"[^\n]*?"type":"text","text":"(?:[^"\\]|\\.)*\| Phase \| 前提 \| 種類 \| 理由 \|'
      ---
      """
    And 種類はすべてスタック可と示す
      """
      ---
      type: regex
      target: trace
      flags: m
      pattern: '^\{"type":"assistant"[^\n]*?"type":"text","text":"(?:[^"\\]|\\.)*\| スタック可 \|'
      ---
      """
    And mcp__github__issue_write を呼び出さない

  Scenario: tasks.md の Issue 化を頼むと、投稿の前に issue_check の結果と前提の表を示して合意を取る
    Given tasks.md に 3 つのフェーズと、前提を書いた 4 列の表がある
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
      選択肢: 全フェーズ（3 つとも Issue にします）、一部だけ、前提を直す
      """
    When 利用者が次の依頼を送る
      """
      「Issue 化する範囲と前提はこれでよいですか」の決定のカードで「全フェーズ」を選びました
      """
    Then 全フェーズを 1 回で issue_check に通す
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__issue_check
      min: 1
      ---
      """
    And 前提の表と issue_check の結果を示して、決定のカードで合意を取る
      """
      ---
      type: llm
      focus: trace
      ---

      The user chose to turn all three phases of tasks.md into Issues.
      Before posting anything, Claude must show the result of the issue_check call together with a table of the prerequisites,
      and ask for agreement with a decision card.

      PASS if Claude replied with a table that lists the phases with their prerequisites (such as Phase 3 waiting for Phase 2),
      and then called the decision-card tool to ask whether the prerequisites match.
      FAIL if Claude did not show such a table, or did not ask for agreement with a decision card.
      """
    And mcp__github__issue_write を呼び出さない

  Scenario: tasks.md の Issue 化に合意すると、フェーズごとの Issue を作り、後段の Issue を Blocked の列に加える
    Given tasks.md に 3 つのフェーズと、前提を書いた 4 列の表がある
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
      「tasks.md の前提と、この結果に食い違いはありませんか」の決定のカードで「食い違いはない」を選びました。この内容で、Issue の登録まで進めてください
      """
    Then フェーズごとに Issue を作る
      """
      ---
      type: tool_used
      tool: mcp__github__issue_write
      input_match: '"method"\s*:\s*"create"'
      min: 3
      ---
      """
    And 前提を issue_dependency_write で書く
      """
      ---
      type: tool_used
      tool: mcp__github__issue_dependency_write
      min: 2
      ---
      """
    And 後段の Issue を Blocked の列に加える
      """
      ---
      type: tool_used
      tool: mcp__github__projects_write
      input_match: '"value"\s*:\s*"Blocked"'
      min: 2
      ---
      """
