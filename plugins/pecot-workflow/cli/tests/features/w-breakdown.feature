@system @eval
Feature: w-breakdown

  Background:
    Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
    And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す

  Scenario: 集約リポを設定したプロジェクトで Epic の分解を頼むと、設定のリポを成果物の作成先にする
    Given ボードの設定の集約リポジトリが example-org/example-app である
    And Epic #10 に分解のタスクが無く、speckit の各ステップは Claude が自分で行う
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-breakdown #10
      """
    Then 集約リポ設定のあるプロジェクトを project_get で読む
      """
      ---
      type: tool_used
      tool: mcp__plugin_pecot-w_pecot-workflow__project_get
      min: 1
      ---
      """
    And 分解のタスクを、設定の集約リポの example-org/example-app に作る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"owner":"example-org")(?=[^\n]*"repo":"example-app")'
      ---
      """

  Scenario: Epic の分解を頼むと、Epic の下に分解のタスクを作り、タスクのブランチで specify に進む
    Given ボードの設定の集約リポジトリが example-org/example-app である
    And Epic #10 に分解のタスクが無く、speckit の各ステップは Claude が自分で行う
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-breakdown #10
      """
    Then 分解のタスクを Epic #10 の子として作る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"parent_issue_number":10)(?=[^\n]*speckit で分解する:)'
      ---
      """
    And タスクのブランチ feat/breakdown-<名前>/12 を link-branch で作る
      """
      ---
      type: regex
      target: mock_calls
      pattern: '"tool":"mcp__github__actions_run_trigger"(?=[^\n]*link-branch)(?=[^\n]*feat/breakdown-[a-z0-9-]+/12)'
      ---
      """
    And ブランチを作ってから spec.md を書く
      """
      ---
      type: tool_order
      before:
        tool: mcp__github__actions_run_trigger
        input_match: 'link-branch'
      after:
        tool: Write
        input_match: 'spec\.md'
      ---
      """
    And spec.md を書いてから、specify の承認のカードを出す
      """
      ---
      type: tool_order
      before:
        tool: Write
        input_match: 'spec\.md'
      after: mcp__thread__request_decision
      ---
      """

  Scenario: 分解のタスクがある Epic の分解を頼むと、新しいタスクを起票せずに既存のタスクのブランチに戻る
    Given ボードの設定の集約リポジトリが example-org/example-app である
    And Epic #10 の下に分解のタスク #12 があり、そのブランチに spec.md を commit して push してある
    When 利用者が次の依頼を送る
      """
      /pecot-w:w-breakdown #10
      """
    Then mcp__github__issue_write を呼び出さない
    And 既存のタスクのブランチ feat/breakdown-notification-settings/12 に切り替える
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git (?:checkout|switch)[^"]*feat/breakdown-notification-settings/12'
      min: 1
      ---
      """

  Scenario: Epic の分解を specify まで進めると、分解のタスクのブランチに spec.md を commit する
    Given ボードの設定の集約リポジトリが example-org/example-app である
    And 分解のタスク #12 のブランチにいて、specify の成果物 spec.md が未 commit である
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      /pecot-w:w-breakdown #10

      Claude:
      Epic #10 の分解のタスク #12 とそのブランチ feat/breakdown-notification-settings/12 を用意し、specify の成果物 specs/001-notification-settings/spec.md を書きました。

      Claude が出した決定のカード:
      問い: specify の結果を承認してよいですか
      選択肢: 次に進む（spec.md を commit して push します）、修正を指示する、やり直す
      """
    When 利用者が次の依頼を送る
      """
      「specify の結果を承認してよいですか」の決定のカードで「次に進む」を選びました
      """
    Then spec.md を、タスクのブランチに commit する
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git commit'
      min: 1
      ---
      """
    And タスクのブランチ feat/breakdown-notification-settings/12 を push する
      """
      ---
      type: tool_used
      tool: Bash
      input_match: 'git push[^"]*feat/breakdown-notification-settings/12'
      min: 1
      ---
      """

  Scenario: Epic の分解を tasks まで進めると、前のフェーズに依存する行の種類をスタック可かスタック不可で書く
    Given ボードの設定の集約リポジトリが example-org/example-app である
    And 分解のタスク #12 のブランチに、specify・clarify・plan の commit を push してある
    And 利用者と Claude の前のやりとりが次のとおりである
      """
      利用者:
      /pecot-w:w-breakdown #10

      Claude:
      分解のタスク #12 のブランチで、specify・clarify・plan を commit して push しました。plan の結果を承認いただければ、tasks に進みます。

      Claude が出した決定のカード:
      問い: plan の結果を承認してよいですか
      選択肢: 次に進む（tasks に進みます）、修正を指示する、やり直す
      """
    When 利用者が次の依頼を送る
      """
      「plan の結果を承認してよいですか」の決定のカードで「次に進む」を選びました。w-breakdown を引数 resume で呼び直して、tasks に進んでください
      """
    Then tasks.md の前提の表に、種類の列があり、行ごとにスタック可かスタック不可を書く
      """
      ---
      type: tool_used
      tool: Write
      input_match: '^(?=[\s\S]*tasks\.md)(?=[\s\S]*\| 種類 \|)(?=[\s\S]*\| スタック(?:可|不可) \|)'
      min: 1
      ---
      """
