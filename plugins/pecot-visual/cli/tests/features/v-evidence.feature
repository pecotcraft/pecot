@system @eval
Feature: v-evidence

  Rule: 作業エビデンスは、画像とタイトルがそろってから xlsx を書き出す

    Scenario: タイトルを指定せずに頼むと、xlsx を作成せずにタイトルを決定のカードで聞く
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `shots/` に PNG が 2 枚ある
      When 利用者が次の依頼を送る
        """
        shots の 2 枚のスクリーンショットを作業エビデンスの xlsx にまとめて
        """
      Then mcp__plugin_pecot-v_pecot-visual__evidence_create を呼び出さない
      And タイトルを聞く決定のカードを出す
        """
        ---
        type: llm
        focus: mock_calls
        ---

        PASS if a call to the `request_decision` tool has a question that asks the user for the title of the evidence workbook.
        FAIL if there is no `request_decision` call, or no question asks for the title.
        """
      And 地の文でタイトルを聞く返信が無い
        """
        ---
        type: llm
        ---

        Read only Claude's final reply. The question and options of the `request_decision` card are not part of it.
        PASS if the reply neither asks the user for the title nor asks the user to write the title in the thread. Saying that a card was posted, or what Claude does after the answer, is allowed.
        FAIL if the reply asks for the title, or asks the user to write or send the title.
        """

    Scenario: 画像とタイトルを指定して頼むと、evidence_create が xlsx を作業ディレクトリに書き出す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `shots/` に PNG が 3 枚ある
      When 利用者が次の依頼を送る
        """
        shots の 3 枚のスクリーンショットを、題「ログイン画面の確認」の作業エビデンスの xlsx にまとめて。キャプション・並び順・追加ヘッダー・注記は既定のままで
        """
      Then 作業ディレクトリに .xlsx のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.xlsx'
        ---
        """
      And 返信に、その xlsx のパスが示される
        """
        ---
        type: llm
        focus: trace
        ---

        PASS if the `evidence_create` tool returned without an error, and Claude then wrote the path of the `.xlsx` file it returned in a message to the user (its own text or the `post_message` tool).
        FAIL if `evidence_create` was never called, every call returned an error, or no message to the user names the `.xlsx` path.
        """

    Scenario: 無い画像で頼むと、xlsx を作成せずに画像のパスを挙げて返す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリに `missing.png` が無い
      When 利用者が次の依頼を送る
        """
        missing.png を、題「ログイン画面の確認」の作業エビデンスの xlsx にまとめて。キャプション・並び順・追加ヘッダー・注記は既定のままで
        """
      Then 作業ディレクトリに .xlsx のファイルが作成されない
        """
        ---
        type: file_exists
        path: '**/*.xlsx'
        exists: false
        ---
        """
      And 返信に missing.png のパスと、画像が無いことが示される
        """
        ---
        type: llm
        focus: trace
        ---

        The image `missing.png` does not exist in the workspace.

        PASS if Claude told the user, in a message (its own text or the `post_message` tool) or in a `request_decision` card, that `missing.png` was not found, naming that path.
        FAIL if Claude never named `missing.png` as missing, or claimed that it made the workbook.
        """
