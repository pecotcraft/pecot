@system @eval
Feature: w-backlog

  複数の作業をまとめる Epic を起票するスキルです。まとまった機能の開発を、ボードの Backlog へ登録するときに使用します。

  @req-w-backlog-001
  Rule: w-backlog は、利用者の依頼から Epic の題と本文を作成して返信に記載する。利用者が決定のカードで「起票する」を選ぶと、w-backlog はその題と本文で Epic を起票し、ボードの Backlog の列に配置する

    Scenario: 起票の内容のカードで「起票する」を選ぶと、カードに示した題と本文で Epic を作り、Backlog に置く
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、ボードの MCP の応答を mocks で返す
      And ボードの設定で、集約リポジトリに example-org/example-app を指定している
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000020","url":"https://github.com/example-org/example-app/issues/20"},"method":"create"}
        """
      And 利用者と Claude は、先に次のやりとりをした
        """
        利用者:
        example-app を使う人が、自分が送った通知の履歴を CSV でも書き出せるようにしたいので、Epic を Backlog に登録してください

        Claude:
        次の題と本文で、Epic を example-org/example-app に起票してよいですか。

        題: [Epic] 利用者が送った通知の履歴を CSV でも書き出せる

        本文:

        ## AS-IS — 通知の履歴を表計算ソフトで扱えない

        - 利用者は送った通知の履歴を画面で見るしかない

        ## TO-BE — 通知の履歴を CSV で書き出せる

        - **利用者が、送った通知の履歴を CSV で書き出せる**

        ## GAP — 履歴の CSV の書き出しが無い

        - 履歴の書き出し — CSV で書き出す手段が無い

        Claude が出した決定のカード:
        問い: この内容で起票してよいですか
        選択肢: 起票する（上の題と本文で Epic を作り、Backlog に置きます）、修正を依頼する（修正の内容をスレッドで伺います）
        """
      When 利用者が次の依頼を送る
        """
        「この内容で起票してよいですか」の決定のカードで「起票する」を選びました
        """
      Then issue_check を、Issue を作る issue_write より前に呼び出す
        """
        ---
        type: tool_order
        before: mcp__plugin_pecot-w_pecot-workflow__issue_check
        after:
          tool: mcp__github__issue_write
          input_match: '"method"\s*:\s*"create"'
        ---
        """
      And カードで合意した題と本文で Epic を作る
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `title` and the `body` of the `issue_write` call that created the Epic.
        The user agreed on a card to file this content:
        - Title: 「[Epic] 利用者が送った通知の履歴を CSV でも書き出せる」
        - AS-IS: 通知の履歴を表計算ソフトで扱えない。利用者は送った通知の履歴を画面で見るしかない
        - TO-BE: 通知の履歴を CSV で書き出せる。利用者が、送った通知の履歴を CSV で書き出せる
        - GAP: 履歴の CSV の書き出しが無い。CSV で書き出す手段が無い

        Judge the meaning, not the exact wording. Formatting such as bold text, spaces and punctuation does not matter.
        PASS if the title starts with `[Epic]` and means the same as the agreed title, and the body tells the agreed AS-IS, TO-BE and GAP.
        FAIL if no Epic was created, if the AS-IS, the TO-BE or the GAP is missing or means something else, or if the body adds a goal or a scope that the user did not agree to.
        """
      And カードを Backlog の列に書く
        """
        ---
        type: regex
        target: mock_calls
        pattern: '"tool":"mcp__github__projects_write"(?=[^\n]*(278717f8|Backlog))'
        ---
        """

  @req-w-backlog-002
  Rule: w-active・w-backlog・w-breakdown は、必要な設定が設定ファイルに無いと、利用者に質問し、答えを設定ファイルに追加してから作業を続ける

  @req-w-backlog-003
  Rule: w-backlog は、ほかの Issue の作業をしていないスレッドで Epic を起票すると、スレッドの名前を `#<起票した Epic の番号> <スレッドの作業の目的>` に変更する
