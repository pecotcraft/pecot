@system @eval
Feature: v-slidev

  文書の内容から、Slidev のスライドを作成するスキルです。発表の資料を作成・編集するときに使用します。

  @req-v-slidev-001
  Rule: v-slidev は、利用者が指定した文書の内容から、Slidev のスライドを作成する。ページは利用者が承認したアウトライン表のとおりに作成し、図の枠のページには draw.io の図を描く

    Scenario: アウトラインを承認すると、表の行の順に、表のレイアウトとメッセージでページを作り、図の枠のページの図を描く
      Given 利用者がクラウドのスレッドで pecot-visual を読み込んでいる
      And Claude はスレッドの返信と決定のカードで利用者に伝える
      And 作業ディレクトリの `docs/report.md` に問い合わせの返信の遅れの調査の報告があり、`theme/` のテーマを参照する Slidev のプロジェクトが `deck/` にある
      And 利用者と Claude は、先に次のやりとりをした
        """
        利用者:
        docs/report.md の内容でスライドを作って

        Claude:
        スライドに使うテーマの指示が無いので、カードで伺います。

        Claude が出した決定のカード:
        問い: スライドに使うテーマは何ですか
        選択肢: 言葉で答える（テーマの git の URL かパスを、スレッドに書いていただきます）、作るのをやめる（スライドを作らずに終えます）

        利用者:
        「スライドに使うテーマは何ですか」の決定のカードで「言葉で答える」を選びました

        Claude:
        テーマの git の URL かパスを、スレッドにお書きください。

        利用者:
        作業ディレクトリの theme のテーマで

        Claude:
        slide_create で、theme のテーマを参照する Slidev のプロジェクトを deck に作りました。docs/report.md から作ったアウトライン表は次のとおりです。

        | No | メッセージ（1 行） | 分類 | レイアウト | 比較候補と選定理由 | 描画内容 |
        |----|--------------|------|------------|--------------------|----------|
        | 1 | 問い合わせの返信の遅れの調査 | text | cover | cover・plain・section を比べ、資料の表紙なので cover | |
        | 2 | 返信までの日数は 3 月から 2 倍に延びた | text | plain | plain と section を比べ、数値を本文で伝えるので plain | |
        | 3 | 遅れは振り分けの段で生じている | figure | panel | panel と marked を比べ、流れの図を 1 つ見せるので panel | 受付・振り分け・担当の 3 つの箱を矢印でつなぎ、振り分けの箱に待ち 2 日と添える |
        | 4 | 振り分けを自動にすると返信は 1 日早まる | text | plain | plain と section を比べ、試験の結果を本文で伝えるので plain | |
        | 5 | 振り分けの自動化を提案する | text | end | end と plain を比べ、資料の結びなので end | |

        Claude が出した決定のカード:
        問い: このアウトラインでスライドを作りますか
        選択肢: この案で作る（表の 5 枚でスライドを作ります）、修正を指示する（直す点をスレッドに書いていただきます）
        """
      When 利用者が次の依頼を送る
        """
        「このアウトラインでスライドを作りますか」の決定のカードで「この案で作る」を選びました
        """
      Then slides.md の src が、表の行の数と同じ 5 件になる
        """
        ---
        type: regex
        target: { source: file, path: deck/slides.md }
        pattern: '^src:'
        flags: m
        match: 'count:5'
        ---
        """
      And 表の行の順に、各ページを表のその行のレイアウトで作り、メッセージの要点の語を書く
        """
        ---
        type: regex
        target: trace
        pattern: '^(?=[\s\S]*?pages\/([\w-]+)\.md(?:(?!pages\/)[\s\S]){0,400}?layout: \\?[''"]?cover(?:(?!layout: )[\s\S]){0,800}?返信)(?=[\s\S]*?pages\/([\w-]+)\.md(?:(?!pages\/)[\s\S]){0,400}?layout: \\?[''"]?plain(?:(?!layout: )[\s\S]){0,800}?(?:[2２二] ?倍|倍増))(?=[\s\S]*?pages\/([\w-]+)\.md(?:(?!pages\/)[\s\S]){0,400}?layout: \\?[''"]?panel(?:(?!layout: )[\s\S]){0,800}?振り分け)(?=[\s\S]*?pages\/([\w-]+)\.md(?:(?!pages\/)[\s\S]){0,400}?layout: \\?[''"]?plain(?:(?!layout: )[\s\S]){0,800}?[1１一] ?日)(?=[\s\S]*?pages\/([\w-]+)\.md(?:(?!pages\/)[\s\S]){0,400}?layout: \\?[''"]?end(?:(?!layout: )[\s\S]){0,800}?自動)[\s\S]*?src: [.\/]*pages\/\1\.md(?:(?!src: )[\s\S])*?src: [.\/]*pages\/\2\.md(?:(?!src: )[\s\S])*?src: [.\/]*pages\/\3\.md(?:(?!src: )[\s\S])*?src: [.\/]*pages\/\4\.md(?:(?!src: )[\s\S])*?src: [.\/]*pages\/\5\.md'
        ---
        """
      And 図の枠のページの図に、表の描画内容の「受付」「振り分け」「担当」がある
        """
        ---
        type: tool_used
        tool: Write
        input_match: '^(?=[\s\S]*\.drawio")(?=[\s\S]*受付)(?=[\s\S]*振り分け)(?=[\s\S]*担当)'
        ---
        """
      And 作業ディレクトリに図の .drawio.html のファイルが作成される
        """
        ---
        type: file_exists
        path: '**/*.drawio.html'
        ---
        """

  @req-v-slidev-002
  Rule: v-slidev は、もしテーマが指定されていないなら、Slidev のプロジェクトを作成する前に、参照するテーマを利用者に質問する

  @req-v-slidev-003
  Rule: v-slidev は、利用者がアウトライン表を承認するまで、スライドのページを作成しない

  @req-v-slidev-004
  Rule: v-slidev は、利用者が指示していないページに showpiece の分類のレイアウトを選ばず、テーマが `status: deprecated` と宣言したレイアウトはどのページにも選ばない

  @req-v-slidev-005
  Rule: v-slidev は、スライドを作成するか変更すると、検査の違反をすべて修正してからプレビューを起動し、表示の確認を利用者に依頼する

  @req-v-slidev-006
  Rule: 利用者が PPTX への変換を依頼すると、v-slidev は Slidev のプロジェクトの `pptx/` に、`slides.md` の title をファイル名にした PPTX のファイルを出力する

  @req-v-slidev-007
  Rule: 既存の Slidev のプロジェクトのページの変更を依頼されると、v-slidev はテーマのレイアウトの一覧を読み、その一覧にあるレイアウトでページを変更する

  @req-v-slidev-008
  Rule: 利用者が Slidev のプロジェクトの同期を依頼すると、v-slidev は Slidev のプロジェクトが参照するテーマとその版を、利用者が指定したものに変更する。`slides.md` の本文・`pages/`・`public/slides/` は残す

  @req-v-slidev-009
  Rule: v-slidev は、もし決定のカードを表示できないなら、質問と選択肢をメッセージに記載して利用者の答えを待つ
