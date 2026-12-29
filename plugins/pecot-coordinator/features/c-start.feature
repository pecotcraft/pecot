@system @eval
Feature: c-start

  Issue ごとにスレッドを作成し、作業を開始させるスキルです。Ready の Issue の作業を、プロジェクトで始めるときに使用します。

  @req-c-start-001
  Rule: c-start は、claude.ai のプロジェクトの coordinator として、ボードで Ready の Issue ごとに作業を始めるかを利用者に聞く。利用者が始めると答えた Issue の作業を、新しいスレッドで開始させる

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
        pattern: '"tool":"mcp__thread__start_thread"(?=[^\n]*(?:#|issues/)11(?!\d))(?=[^\n]*/pecot-w:w-active)(?![^\n]*"title":"[^"]*(?:#|issues/)12(?!\d))(?![^\n]*/pecot-w:w-active\s+[^\s"]*(?:#|/)12(?!\d))'
        weight: 2
        ---
        """
      And 立てるスレッドは、#11 の 1 つだけにする
        """
        ---
        type: tool_used
        tool: mcp__thread__start_thread
        min: 1
        max: 1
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

  @req-c-start-002
  Rule: c-start は、ブランチ・開いた PR・作業中のスレッド・投稿済みの着手のカードのどれも無い Ready の Issue にだけ、着手のカードを投稿する

  @req-c-start-003
  Rule: c-start は、スレッドが計画の承認を待っている Issue について、計画のコメントへのリンクを持つ「プランが届いています」の見出しと承認のカードを、チャットに表示する

  @req-c-start-004
  Rule: c-start は、利用者が Issue の起票を依頼すると、起票するスレッドを開始する

  @req-c-start-005
  Rule: c-start は、利用者が名前を挙げた Epic ごとに、w-breakdown で分解するスレッドを 1 つだけ開始する

  @req-c-start-006
  Rule: c-start は、Issue の無い作業を依頼されると、作業の大小に関係なく、w-ready を実行するスレッドを作成する
