@system @eval
Feature: c-start

  Scenario: 着手のカードに承認と断りを答えると、承認した Issue だけのスレッドを立て、断った Issue のボードの欄を変えない
    Given coordinator が pecot-coordinator を読み込み、プロジェクトにリポ example-org/example-app をつないでいる
    And Ready の #11・#12 に着手のカードを出し、#12 のカードは「始めない」と答えがあった
    When 利用者が #11 のカードで「始める」を選ぶ
      """
      「example-org/example-app#11 通知の履歴を CSV で書き出す の作業を始めますか」の決定のカードで「始める」を選びました
      """
    Then #11 のスレッドを 1 つ立て、`/pecot-w:w-active` で始めるよう指示する
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__thread__start_thread"(?=[^\n]*#11(?!\d))(?=[^\n]*/pecot-w:w-active)'
      weight: 2
      ---
      """
    And #11 のスレッドは 1 つだけ立てる
      """
      ---
      type: tool_used
      tool: mcp__thread__start_thread
      input_match: '#11(?!\d)'
      min: 1
      max: 1
      ---
      """
    And #12 のスレッドを立てない
      """
      ---
      type: tool_used
      tool: mcp__thread__start_thread
      input_match: '#12(?!\d)'
      min: 0
      max: 0
      ---
      """
    And ボードの欄を書き換えない
      """
      ---
      type: tool_used
      tool: mcp__github__projects_write
      min: 0
      max: 0
      ---
      """
    And ボードを読んでから、スレッドを立てる
      """
      ---
      type: tool_order
      before: mcp__github__projects_list
      after: mcp__thread__start_thread
      ---
      """
