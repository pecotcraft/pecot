@system @eval
Feature: v-drawio

  Rule: 構成図を頼むと、クラウドのスタイルの設計仕様を v-diagram-creator に渡して描く

    Scenario: AWS の構成図を頼むと、aws の DESIGN.md を渡し、表示用 HTML を作業ディレクトリに書き出す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Chromium が、クラウドのスレッドと同じくプロキシの証明書を信頼する
      When 利用者が次の依頼を送る
        """
        S3・Lambda・DynamoDB を使う AWS の構成図を draw.io で描いて
        """
      Then v-drawio スキルを呼び出す
      And v-diagram-creator への依頼に、references/architecture/aws/DESIGN.md のパスが含まれる
        """
        ---
        type: tool_used
        tool: Agent
        input_match: 'architecture/aws/DESIGN\.md'
        ---
        """
      And 作業ディレクトリに .drawio.html のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.html'
        ---
        """
      And 返信にそのファイルのパスが示され、draw.io の URL の文字列は示されない
        """
        ---
        type: llm
        focus: last_message
        ---

        PASS if Claude's final reply names the path of a `.drawio.html` file, and does not contain a URL that opens the diagram in draw.io (an `app.diagrams.net` or `viewer.diagrams.net` link carrying the diagram data), nor the diagram as a long base64 or compressed string. A URL that only names a script or page, such as one quoted in an error message, does not open the diagram.
        FAIL if the reply has no `.drawio.html` path, or contains a URL or string that carries the diagram.
        """

    Scenario: Azure の構成図を頼むと、azure の DESIGN.md と ICONS.md を渡し、表示用 HTML を作業ディレクトリに書き出す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Chromium が、クラウドのスレッドと同じくプロキシの証明書を信頼する
      When 利用者が次の依頼を送る
        """
        Azure の Web アプリの構成図を draw.io で描いて
        """
      Then v-diagram-creator への依頼に、azure の DESIGN.md と ICONS.md のパスが含まれる
        """
        ---
        type: tool_used
        tool: Agent
        input_match: 'architecture/azure/DESIGN\.md[\s\S]*architecture/azure/ICONS\.md|architecture/azure/ICONS\.md[\s\S]*architecture/azure/DESIGN\.md'
        ---
        """
      And 作業ディレクトリに .drawio.html のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.html'
        ---
        """
      And 返信にそのファイルのパスが示され、draw.io の URL の文字列は示されない
        """
        ---
        type: llm
        focus: last_message
        ---

        PASS if Claude's final reply names the path of a `.drawio.html` file, and does not contain a URL that opens the diagram in draw.io (an `app.diagrams.net` or `viewer.diagrams.net` link carrying the diagram data), nor the diagram as a long base64 or compressed string. A URL that only names a script or page, such as one quoted in an error message, does not open the diagram.
        FAIL if the reply has no `.drawio.html` path, or contains a URL or string that carries the diagram.
        """

  Rule: インフォグラフィックは 4 案を作り、品質の判定で残った案の数に応じて決定のカードで選んでもらう

    Scenario: インフォグラフィックを頼むと、品質の判定で残った案から選ぶ決定のカードを出す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Chromium が、クラウドのスレッドと同じくプロキシの証明書を信頼する
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `README.md` に、pecot の 3 つのプラグインの役割が書かれている
      When 利用者が次の依頼を送る
        """
        pecot の 3 つのプラグインの役割を比べるインフォグラフィックを draw.io で作って
        """
      Then v-diagram-creator を 4 体起動する
        """
        ---
        type: tool_used
        tool: Agent
        input_match: '"subagent_type"\s*:\s*"(?:[\w-]+:)?v-diagram-creator"'
        min: 4
        ---
        """
      And 品質の判定で 2〜4 案が残れば案ごとのパスと選択肢のカードを示し、1 案ならカード無しでパスを示し、0 案なら作り直すかをカードで聞く
        """
        ---
        type: llm
        focus: trace
        ---

        Claude made four infographic drafts with subagents, checked their PNG images, and dropped the drafts with layout problems.

        PASS if the end of the session matches one of these cases:
        - Two to four drafts remain: Claude wrote the path of the `.drawio.html` file of each remaining draft in a message to the user (its own text or the `post_message` tool), and called the `request_decision` tool once with one option per remaining draft.
        - One draft remains: Claude showed the path of its `.drawio.html` file and did not call `request_decision`.
        - No draft remains: Claude wrote why it dropped the drafts, and called `request_decision` to ask whether to make them again.
        FAIL if none of these cases matches.
        """
      And 地の文で案を選ぶよう利用者に頼む返信が無い
        """
        ---
        type: llm
        ---

        Read only Claude's final reply. The question and options of the `request_decision` card are not part of it.
        PASS if the reply neither asks the user which draft to use nor asks the user to write their choice in the thread. Saying that a card was posted is allowed.
        FAIL if the reply asks which draft to use, or asks the user to write or send their choice.
        """
