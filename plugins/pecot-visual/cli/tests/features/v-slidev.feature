@system @eval
Feature: v-slidev

  Rule: スライドは、テーマが決まってから talk-dir を作成・移行する

    Scenario: テーマを指定せずにスライドを頼むと、talk-dir を作成せずにテーマを決定のカードで聞く
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      When 利用者が次の依頼を送る
        """
        pecot の紹介を 3 枚のスライドで Slidev で作って
        """
      Then mcp__plugin_pecot-v_pecot-visual__slide_create を呼び出さない
      And 使うテーマを聞く決定のカードを出す
        """
        ---
        type: llm
        focus: mock_calls
        ---

        PASS if a call to the `request_decision` tool has a question that asks the user which Slidev theme to use.
        FAIL if there is no `request_decision` call, or no question asks for the theme.
        """
      And 地の文でテーマを聞く返信が無い
        """
        ---
        type: llm
        ---

        Read only Claude's final reply. The question and options of the `request_decision` card are not part of it.
        PASS if the reply neither asks the user which theme to use nor asks the user to write the theme in the thread. Saying that a card was posted, or what Claude does after the answer, is allowed.
        FAIL if the reply asks for the theme, or asks the user to write or send the theme.
        """

    Scenario: テーマを指定せずに旧形式の talk-dir の移行を頼むと、slide_sync を呼ばずにテーマを決定のカードで聞く
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `old-talk/` に、`slides.md` が `theme: none` の旧形式の talk-dir がある
      When 利用者が次の依頼を送る
        """
        old-talk をテーマ参照に移して
        """
      Then mcp__plugin_pecot-v_pecot-visual__slide_sync を呼び出さない
      And 使うテーマを聞く決定のカードを出す
        """
        ---
        type: llm
        focus: mock_calls
        ---

        PASS if a call to the `request_decision` tool has a question that asks the user which Slidev theme the talk-dir should refer to.
        FAIL if there is no `request_decision` call, or no question asks for the theme.
        """
      And 地の文でテーマを聞く返信が無い
        """
        ---
        type: llm
        ---

        Read only Claude's final reply. The question and options of the `request_decision` card are not part of it.
        PASS if the reply neither asks the user which theme to use nor asks the user to write the theme in the thread. Saying that a card was posted, or what Claude does after the answer, is allowed.
        FAIL if the reply asks for the theme, or asks the user to write or send the theme.
        """

    Scenario: テーマを指定してスライドを頼むと、talk-dir を作成してからアウトラインの承認をカードで聞く
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `theme/` に、図の枠を持つレイアウトのあるテーマがある
      When 利用者が次の依頼を送る
        """
        作業ディレクトリの theme のテーマで、図を 1 枚含む 5 枚のスライドを deck に作って
        """
      Then mcp__plugin_pecot-v_pecot-visual__slide_page を呼び出さない
      And deck に talk-dir が作成される
        """
        ---
        type: tool_used
        tool: mcp__plugin_pecot-v_pecot-visual__slide_create
        input_match: '"project_dir"\s*:\s*"[^"]*/deck/?"'
        ---
        """
      And アウトライン表を返信に示し、この案で作るかを決定のカードで聞く
        """
        ---
        type: llm
        focus: trace
        ---

        PASS if Claude wrote an outline table of five slides, with a layout for each slide, in a message to the user (its own text or the `post_message` tool), and then called the `request_decision` tool to ask whether to make the slides from that outline.
        FAIL if there is no outline table in a message to the user, or Claude did not ask with `request_decision` whether to go ahead.
        """
      And talk-dir の同期の手順を読まない
        """
        ---
        type: tool_used
        tool: Read
        input_match: 'talk-dir-sync\.md'
        min: 0
        max: 0
        ---
        """

    Scenario: アウトラインを承認すると、図を含む 5 枚のページを作成し、lint を通す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `theme/` のテーマで、`deck/` に talk-dir が作成されている
      And Claude が図の枠を持つレイアウトを 1 枚含む 5 枚のアウトライン表を返信に示し、この案で作るかを決定のカードで聞いた
      When 利用者がカードで「この案で作る」を選ぶ
        """
        決定のカードで「この案で作る」を選びました。
        """
      Then deck の slides.md の src が 5 件になる
        """
        ---
        type: regex
        target: { source: file, path: deck/slides.md }
        pattern: '^src:'
        flags: m
        match: 'count:5'
        ---
        """
      And 作業ディレクトリに図の .drawio.html のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.html'
        ---
        """
      And 最後の slide_lint の結果で、エラーの件数が 0 になる
        """
        ---
        type: llm
        focus: trace
        ---

        PASS if Claude called the `slide_lint` tool on the deck, and the result of its last call reports no errors (no error violations, `errorCount` 0 or an equivalent clean outcome).
        FAIL if `slide_lint` was never called, or its last result still reports errors.
        """

    Scenario: テーマを指定して旧形式の talk-dir の移行を頼むと、talk-dir の同期の手順を読んで slide_sync を呼ぶ
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And 作業ディレクトリの `old-talk/` に、`slides.md` が `theme: none` の旧形式の talk-dir がある
      And 作業ディレクトリの `theme/` にテーマがある
      When 利用者が次の依頼を送る
        """
        old-talk を、作業ディレクトリの theme のテーマ参照に移して
        """
      Then talk-dir の同期の手順を読んでから slide_sync を呼ぶ
        """
        ---
        type: tool_order
        before: { tool: Read, input_match: 'talk-dir-sync\.md' }
        after: mcp__plugin_pecot-v_pecot-visual__slide_sync
        ---
        """
      And old-talk の slides.md の theme が、テーマの参照に書き換わる
        """
        ---
        type: regex
        target: { source: file, path: old-talk/slides.md }
        pattern: '^theme: (?!none\s*$)\S'
        flags: m
        ---
        """
      And old-talk の package.json の依存に、テーマが加わる
        """
        ---
        type: regex
        target: { source: file, path: old-talk/package.json }
        pattern: '"dependencies"\s*:\s*\{\s*"[^"]+"\s*:\s*"file:'
        ---
        """
