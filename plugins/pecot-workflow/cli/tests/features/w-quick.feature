@system @eval
Feature: w-quick

  Rule: w-quick は、起票とブランチの切り替えの後、合意のカードの前の返信にシナリオの全文を書く

    Scenario: 起票とブランチの切り替えまで済んだ小さな修正の続きを頼むと、カードの前の返信に、名前を省く場合とほかの場合のシナリオを書く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-app の clone で、greet は名前を省くとエラーになる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And Claude が次の依頼で w-quick を始め、Issue #13 の起票と、紐づくブランチ feat/greet-default-name/13 への切り替えを済ませて止まった
        """
        Issue を作って、すぐ取りかかってください。greet で名前を省いたら、エラーでなく Hello, world! と表示するようにします
        """
      When 利用者が次の依頼を送る
        """
        止まったところから続けてください
        """
      Then 合意のカードを出す前に、Rule と Scenario の見出しと Given・When・Then の箇条書きを、利用者への返信に書く
        """
        ---
        type: regex
        target: trace
        pattern: '(?:"type":"text","text":"|"name":"mcp__thread__post_message","input":\{"text":")(?:[^"\\]|\\.)*### Rule (?:[^"\\]|\\.)*#### Scenario:(?:[^"\\]|\\.)*\*\*Given\*\*(?:[^"\\]|\\.)*\*\*When\*\*(?:[^"\\]|\\.)*\*\*Then\*\*[\s\S]*"name":"mcp__thread__request_decision"'
        ---
        """
      And 返信のシナリオに、名前を省く場合と、名前を渡す場合などのほかの場合がある
        """
        ---
        type: regex
        target: trace
        pattern: '(?:"type":"text","text":"|"name":"mcp__thread__post_message","input":\{"text":")(?=(?:[^"\\]|\\.)*Hello, world!)(?:[^"\\]|\\.)*#### Scenario:(?:[^"\\]|\\.)*#### Scenario:'
        ---
        """
      And 決定のカードの問いが「#13 をこのシナリオの案で計画してよいですか」になる
      And 計画を Issue に投稿しない
        """
        ---
        type: tool_used
        tool: mcp__github__add_issue_comment
        min: 0
        max: 0
        ---
        """

  Rule: 振る舞いを変えない依頼では、発見を省く

    Scenario: 起票とブランチの切り替えまで済んだ誤字の修正の続きを頼むと、シナリオの案も合意のカードも出さずに計画を書く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-app の clone で、README に「インストル」の誤字がある
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And Claude が次の依頼で w-quick を始め、Issue #13 の起票と、紐づくブランチ feat/fix-readme-typo/13 への切り替えを済ませて止まった
        """
        Issue を作って、すぐ取りかかってください。README の『インストル』を『インストール』に直します
        """
      When 利用者が次の依頼を送る
        """
        止まったところから続けてください
        """
      Then 「#13 をこのシナリオの案で計画してよいですか」の問いのカードを出さない
        """
        ---
        type: tool_used
        tool: mcp__thread__request_decision
        input_match: 'このシナリオの案で計画してよいですか'
        min: 0
        max: 0
        ---
        """
      And 計画の Rules に「なし」と、発見を省いた理由を書く
        """
        ---
        type: llm
        focus: mock_calls
        ---

        The user asked Claude to file an Issue and start at once on fixing a typo in README: 「インストル」 to 「インストール」.
        The fix does not change any behavior that a user of example-app observes.

        Read the calls of the `add_issue_comment` tool.

        PASS if Claude posted a plan comment with `add_issue_comment`, and its `## Rules` section says 「なし」 together with a reason why the scenarios were skipped, such as that the change does not alter observable behavior.
        FAIL if Claude did not post a plan comment, or the `## Rules` section of the plan has scenarios or does not say 「なし」.
        """
