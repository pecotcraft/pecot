@system @eval
Feature: v-drawio

  構成図や処理の流れの図を、draw.io の形式で作成するスキルです。構成や手順を図で説明するときに使用します。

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
      Then 作業ディレクトリに .drawio.html のファイルが作成される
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

        PASS if the image shows all four steps as labeled shapes, connected by lines or arrows in that order, and shows two separate destinations leaving 支払いの確認, one for 返金 and one for 請求の取り消し. Labels may be worded differently if the meaning is the same. The two destinations may stand between 支払いの確認 and 通知, and the two lines may share a segment before they split.
        FAIL if a step is missing, the steps are connected in another order, or one of the two destinations of the branch is missing.
        """

  @req-v-drawio-002
  Rule: v-drawio は、依頼の内容から図の用途を判断し、用途ごとに決めたスタイルで描画する

  @req-v-drawio-003
  Rule: v-drawio は、図の作成を依頼されると、依頼された図ごとに案を 1 つだけ作成する

  @req-v-drawio-004
  Rule: v-drawio は、図のファイルの出力先を、利用者が指定したパス、プロジェクトの `.pecotv/work/drawio/`、利用を許可されたフォルダーの順で決める

  @req-v-drawio-005
  Rule: v-drawio は、AWS か Azure の構成図を依頼されると、サービスを draw.io の図形と同じ形と色で描画する

  @req-v-drawio-006
  Rule: v-drawio は、もし依頼されたサービスの図形が draw.io に無いなら、サービスの名前を記載した四角形で描画する

  @req-v-drawio-007
  Rule: v-drawio は、もし依頼されたサービスの図形が draw.io に無いなら、そのサービスの名前を返信で利用者に伝える

  @req-v-drawio-008
  Rule: v-drawio は、もし図のファイルを作成できる場所を特定できないなら、図を作成せずに、図のファイルを保存するフォルダーを利用者に質問する

  @req-v-drawio-009
  Rule: v-drawio は、もしラベルに指定されたテーマの書体を読み込めないなら、書体の名前を返信に記載する
