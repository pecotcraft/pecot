@system @eval
Feature: w-ready

  依頼された作業の Issue を起票するスキルです。まだ Issue の無い修正や機能の追加を依頼するときに使用します。

  @req-w-ready-001
  Rule: w-ready は、依頼された作業か、Epic か Tracker の次のサブタスクを 1 件計画し、Issue に起票する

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
      Then カードで合意した題と本文で Issue を作る
        """
        ---
        type: llm
        focus: mock_calls
        ---

        Read the `title` and the `body` of the `issue_write` call that created the Issue.
        The user agreed on a card to file this content:
        - Title: 「[Task] #10-02: 利用者が受け取り方を選ぶコマンドを足す」
        - Goal: 利用者が受け取り方を選ぶコマンドがある。今は、利用者が通知の受け取り方（すべて・重要なものだけ・止める）をコマンドで選べない
        - Acceptance: 利用者がコマンドで受け取り方を選ぶと、その値が保存される。コマンドのテストで確認する
        - Waits for merge: #21 を待つ。コマンドの説明を、#21 が足す README の使い方の節に載せるため

        Judge the meaning, not the exact wording. Formatting such as bold text, spaces and punctuation does not matter.
        PASS if the title starts with `[Task] #10-02:` and means the same as the agreed title, and the body tells the agreed goal, the agreed acceptance and the reason to wait for #21.
        FAIL if no Issue was created, if the goal, the acceptance or the reason to wait for #21 is missing or means something else, or if the body adds work that the user did not agree to.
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
        pattern: '"tool":"mcp__github__issue_dependency_write"(?=[^\n]*"method":"add")(?:(?=[^\n]*"type":"blocked_by")(?=[^\n]*"related_issue_number":21[,}])|(?=[^\n]*"type":"blocking")(?=[^\n]*"issue_number":21[,}])(?=[^\n]*"related_issue_number":22[,}]))'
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

  @req-w-ready-002
  Rule: w-ready は、前提のあるサブタスクを Blocked の列に配置し、前提の無いサブタスクを Ready の列に配置する

  @req-w-ready-003
  Rule: 依頼に親の指定が無いとき、w-ready は、依頼の作業を目的に含む Epic か Tracker を親にし、無ければ親の無い Issue を作成する。利用者には、判断の結果と理由を提示する

  @req-w-ready-004
  Rule: 依頼と同じ内容のサブタスクが、親の下の Pending・Blocked・Ready・Active・In Review のいずれかの列にあるとき、w-ready は起票の内容を作成せず利用者に確認する

  @req-w-ready-005
  Rule: 親が Tracker のとき、w-ready は Tracker の本文の一覧から 1 行を選択し、その行の alert を修正するサブタスクを計画する

  @req-w-ready-006
  Rule: w-ready は、サブタスクの題の番号を、親の sub-issue の題で使われている番号の最大値に 1 を足した 2 桁の数にする

  @req-w-ready-007
  Rule: 「起票して」と依頼されると、w-ready は起票の内容を提示し、利用者の確認の後に Issue を作成して終了する。提示した内容を修正したときは、もう一度確認する。「直して」「作って」と依頼されると、確認せずに Issue を作成し、w-active で計画の承認の依頼まで進む

  @req-w-ready-008
  Rule: w-ready は、利用者が pecot-lane の値を指定したときだけ、その値を Issue に設定する

  @req-w-ready-009
  Rule: w-ready は、ほかの Issue の作業をしていないスレッドで Issue を起票すると、スレッドの名前を `#<起票した Issue の番号> <スレッドの作業の目的>` に変更する

  @req-w-ready-010
  Rule: w-ready は、作成したサブタスクを Ready の Issue の前提に追加すると、その Issue を Blocked の列に移動する

  @req-w-ready-011
  Rule: w-ready は、既存の Issue がサブタスクのマージを待つ必要があるとき、サブタスクの番号とマージを待つ理由を、その Issue の本文の「## Waits for merge」に追加する
