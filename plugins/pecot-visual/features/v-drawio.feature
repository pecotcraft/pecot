@system @eval
Feature: v-drawio

  @req-v-drawio-001
  Rule: v-drawio は、利用者が Claude Code に依頼した内容を draw.io の図として作成する。図は、ブラウザで開くと draw.io で図を表示する HTML ファイル、図の画像の PNG・SVG・PDF のファイルに書き出す

    Scenario: 処理の流れを書いた文書を図にするよう頼むと、文書の工程と分かれ道を描いた図を書き出し、表示用 HTML のパスを示す
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Chromium が、クラウドのスレッドと同じくプロキシの証明書を信頼する
      And 作業ディレクトリの `docs/flow.md` に、注文のキャンセルの 4 つの工程と、支払いの確認での分かれ道が書かれている
      When 利用者が次の依頼を送る
        """
        docs/flow.md の処理の流れを図にして、docs/flow.drawio に保存して
        """
      Then 図を描く v-diagram-creator のエージェントを起動する
        """
        ---
        type: tool_used
        tool: Agent
        input_match: '"subagent_type"\s*:\s*"(?:[\w-]+:)?v-diagram-creator"'
        ---
        """
      And 作業ディレクトリに .drawio.html のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.html'
        ---
        """
      And 作業ディレクトリに .drawio.png のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.png'
        ---
        """
      And 作業ディレクトリに .drawio.pdf のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.pdf'
        ---
        """
      And 最後の返信に、表示用 HTML のパスがある
        """
        ---
        type: regex
        target: last_message
        pattern: '\.drawio\.html'
        ---
        """
      And 図に、文書の 4 つの工程が文書の順に線でつながり、支払いの確認から返金と請求の取り消しの 2 つの行き先が出ている
        """
        ---
        type: llm
        focus: { source: file, path: docs/flow.drawio.png }
        ---

        The image is a diagram drawn from a document that describes the cancellation of an order in four steps, in this order: 受付 (receive the request), 在庫の戻し (return the goods to stock), 支払いの確認 (check the payment), 通知 (notify the user). At 支払いの確認 the flow branches: if the payment is done, 返金 (refund); if not, 請求の取り消し (cancel the charge).

        PASS if the image shows all four steps as labeled shapes, connected by lines or arrows in that order, and shows two separate destinations leaving 支払いの確認, one for 返金 and one for 請求の取り消し. Labels may be worded differently if the meaning is the same.
        FAIL if a step is missing, the steps are connected in another order, or one of the two destinations of the branch is missing.
        """

  @req-v-drawio-002
  Rule: v-drawio は、依頼の内容から図の用途を判断し、用途ごとに決めたスタイルで描画する

  @req-v-drawio-003
  Rule: v-drawio は、スライドに添える図ではレイアウトの異なる 4 つの案を作成し、4 つの案のどれを使うかを利用者に選択させる

  @req-v-drawio-004
  Rule: v-drawio は、図のファイルの出力先を利用者が指定したパスにし、指定が無ければ作業ディレクトリの `.pecotv/work/drawio/` にする
