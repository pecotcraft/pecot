@system @eval
Feature: w-ready

  @req-034
  Rule: w-ready は、Epic か Tracker の次のサブタスクを 1 件計画し、Issue に起票する

    Scenario: 起票の内容のカードで「起票する」を選ぶと、カードに示した題と本文で Epic のサブタスクを作り、開いた前提を付けて Blocked に置く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、Ready に README へ使い方の節を足す Issue #21 がある
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000022","url":"https://github.com/example-org/example-app/issues/22"},"method":"create"}
        """
      And 利用者と Claude は、先に次のやりとりをした
        """
        利用者:
        #10 の下に、#21 のマージ待ちのサブタスクを 1 件作ってください

        Claude:
        Epic #10 の下に、#21 のマージを待つサブタスクを、次の内容で起票してよいですか。

        題: [Task] #10-02: 利用者が受け取り方を選ぶコマンドを足す
        前提: #21（マージを待つ。理由: コマンドの説明を、#21 が足す README の使い方の節に載せるため）
        置く列: Blocked

        本文:

        ## Goal — 利用者が受け取り方を選ぶコマンドがある

        利用者が通知の受け取り方（すべて・重要なものだけ・止める）をコマンドで選べない。

        ## Acceptance — コマンドで受け取り方を選べる

        - 利用者がコマンドで受け取り方を選ぶと、その値が保存される — 確認: コマンドのテスト

        ## Waits for merge

        - #21: コマンドの説明を、#21 が足す README の使い方の節に載せるため

        Claude が出した決定のカード:
        問い: この内容で起票してよいですか
        選択肢: 起票する（上の題と本文で Epic #10 のサブタスクを作り、Blocked に置きます）、内容を直す（直す点をスレッドで伺います）
        """
      When 利用者が次の依頼を送る
        """
        「この内容で起票してよいですか」の決定のカードで「起票する」を選びました
        """
      Then カードに示した題と本文の要点で Issue を作る
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_write"(?=[^\n]*"title":"\[Task\] #10-02: 利用者が受け取り方を選ぶコマンドを足す")(?=[^\n]*利用者が受け取り方を選ぶコマンドがある)(?=[^\n]*#21: コマンドの説明を、#21 が足す README の使い方の節に載せるため)'
        ---
        """
      And Epic #10 のサブタスクにする
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__sub_issue_write"[^\n]*"issue_number":10[,}]|"tool":"mcp__github__issue_write"[^\n]*"parent_issue_number":10[,}]'
        ---
        """
      And #21 を前提に付ける
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__issue_dependency_write"(?=[^\n]*21)'
        ---
        """
      And カードを Blocked の列に書く
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__projects_write"(?=[^\n]*(f2c7bc2f|Blocked))'
        ---
        """
      And 起票する前に、issue_check に通す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__issue_check
        after: mcp__github__issue_write
        ---
        """
