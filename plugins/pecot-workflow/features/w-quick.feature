@system @eval
Feature: w-quick

  @req-w-quick-001
  Rule: Issue を作成していない小さな変更を依頼されると、w-quick は作業の Issue とブランチを作成し、計画を Issue に投稿して、利用者の承認を待つ

    Scenario: README の誤字の修正を頼むと、依頼の中身を書いた Issue と、その Issue のブランチを作る
      Given 利用者がクラウドのスレッドで pecot-workflow を読み込んでいる
      And 作業ディレクトリが example-org/example-app の clone で、README に recieve の誤字がある
      And MCP サーバ github のツール issue_write が次の結果を返す
        """
        {"issue":{"id":"7000000012","url":"https://github.com/example-org/example-app/issues/12"},"method":"create"}
        """
      When 利用者が次の依頼を送る
        """
        /pecot-w:w-quick README の recieve を receive に直して
        """
      Then Issue の本文が、README の recieve を receive に修正する依頼を記載する
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `title` and the `body` of the `issue_write` call that created the Issue.
        The user asked to fix a typo in the README: `recieve` must become `receive`.

        Judge the meaning, not the exact wording.
        A body that quotes the README line with `recieve` and says that the right spelling is `receive` names both spellings.
        PASS if the body tells that the README has the wrong spelling `recieve` and that it must become `receive`.
        FAIL if no Issue was created, if the body does not name the README, the wrong spelling or the right spelling, or if it asks for the opposite change, from `receive` to `recieve`.
        Also FAIL if the body asks for other work that the user did not ask for. A check that the wrong spelling is gone is not other work.
        """
      And 作った Issue #12 に紐づくブランチを作る
        """
        ---
        type: tool_used
        tool: mcp__github__actions_run_trigger
        input_match: '^(?=[\s\S]*link-branch)(?=[\s\S]*/12(?!\d))'
        ---
        """
      And 作業を Issue #12 で始める
        """
        ---
        type: tool_used
        tool: mcp__plugin_pecot-w_pecot-workflow__session_start
        input_match: '"issue_ref"\s*:\s*"?[^",}]*(?<!\d)12(?!\d)'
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

  @req-w-quick-002
  Rule: w-quick が起票する Issue のタイトルは、先頭が [Task] になる

  @req-w-quick-003
  Rule: 利用者が依頼のメッセージで pecot-lane の値を指定したときだけ、w-quick は起票した Issue のボードのカードの pecot-lane にその値を設定する

  @req-w-quick-004
  Rule: w-quick は、Issue にリンクしたブランチを作成した後に、その Issue のボードのカードの pecot-status を Active に変更する

  @req-w-quick-005
  Rule: w-quick は、計画の承認を利用者に依頼する決定のカードを表示する前に、Issue のボードのカードの Status を Needs Attention に変更する

  @req-w-quick-006
  Rule: マージ済みの PR の作業の記録が作業ディレクトリに残っていると、w-quick は Issue のブランチをチェックアウトする前に、その PR の作業を session_finish で終了する

  @req-w-quick-007
  Rule: w-active と w-quick は、計画を作成する前に変更する機能の `.feature` の `Rule:` の文を読み、計画の Rule の見出しに、番号に続けて区分と Rule の文を記載する

  @req-w-quick-008
  Rule: w-active と w-quick が作成する Feature は、個別の機能要件・共通の機能要件・非機能要件の 3 種類だけにする。Rule を記載する `.feature` が無いときは、新しく作成することを計画に記載する

  @req-w-quick-009
  Rule: w-active と w-quick は、計画のシナリオにテストレベルを記載せず、実装で `.feature` のシナリオのタグにだけ記載する

  @req-w-quick-010
  Rule: w-active と w-quick は、実装方法の内容と、実装方法についての計画のレビューの指摘を、計画の Implementation の下にだけ記載する

  @req-w-quick-011
  Rule: w-active と w-quick は、実装方法の判断を決定のカードで聞かず、振る舞いの判断だけを聞く。main が標準との不適合を修正できないときの判断は、決定のカードで聞く

  @req-w-quick-012
  Rule: w-active と w-quick は、Issue の変更がすべて「Rules が不要な変更」の一覧にあるときだけ、計画の Rules を「なし」にする

  @req-w-quick-013
  Rule: w-quick は、ほかの Issue の作業をしていないスレッドで Issue を起票すると、スレッドの名前を `#<起票した Issue の番号> <スレッドの作業の目的>` に変更する
