Feature: drawio_export

  draw.io の図を、SVG と PDF に変換するツールです。v-drawio が、図のファイルを書き出すときに使用します。

  @req-drawio_export-001
  Rule: drawio_export は、draw.io の図を、SVG と、SVG と同じ名前の PDF に書き出す

    @system-integration
    Scenario: 日本語のラベルがある図から、SVG と、SVG と同じ大きさの 1 ページの PDF を作成する
      Given 作業ディレクトリに、`実描画の確認` と `日本語テキストを含む図形` をラベルとする図 `diagram.drawio` がある
      And 実行環境に、日本語の書体 Noto Sans CJK JP がインストールされている
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.drawio.svg"}
        """
      Then 結果の `file` が `diagram.drawio.svg` のパス、`pdf` が `diagram.drawio.pdf` のパスになり、2 つのファイルが作成される
      And PDF は 1 ページで、用紙の大きさが SVG の幅と高さに一致する
      And PDF から、図の 2 つのラベルを文字として抽出できる
      And PDF に Noto Sans CJK JP が埋め込まれる

    @component-integration
    Scenario: out_path を省略すると、入力ファイルと同じディレクトリに SVG と PDF を作成する
      Given 作業ディレクトリに、図 `diagram.drawio` がある
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio"}
        """
      Then 入力ファイルと同じディレクトリに、`diagram.drawio.svg` と `diagram.drawio.pdf` が作成される

    @system-integration
    Scenario: 処理の遅い環境でも、SVG と PDF を作成する
      Given 作業ディレクトリに、図 `diagram.drawio` がある
      And 実行環境の負荷が高く、`drawio_export` が draw.io の画面を開くまでの時間が、通常より 4 秒長い
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.drawio.svg"}
        """
      Then 30 秒以内に、`diagram.drawio.svg` と `diagram.drawio.pdf` が作成される

    @system
    Scenario: 出力先に /work/out/architecture.svg を指定すると、同じディレクトリに architecture.pdf も作成する
      Given `/work/flow.drawio` に図が保存されている
      And ディレクトリ `/work/out` がある
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/out/architecture.svg"}
        """
      Then `/work/out/architecture.svg` が作成される
      And `/work/out/architecture.pdf` が作成される

  @req-drawio_export-007
  Rule: drawio_export は、書き出した SVG と PDF のパスを返す

  @req-drawio_export-002
  Rule: drawio_export は、pdf に false を指定すると、SVG だけを書き出す

    @component-integration
    Scenario: PDF が既にあるディレクトリで pdf に false を指定すると、SVG を作成し、PDF を変更しない
      Given 作業ディレクトリに、図 `diagram.drawio` と、以前に作成した `diagram.drawio.pdf` がある
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.drawio.svg", "pdf": false}
        """
      Then `diagram.drawio.svg` が作成され、結果の `pdf` が `null`、`pdfFailed` が `false` になる
      And `diagram.drawio.pdf` の内容は変わらない

  @req-drawio_export-003
  Rule: drawio_export は、PDF の作成に失敗しても SVG を作成し、PDF の失敗を成功の結果の中で知らせる

    @component-integration
    Scenario: PDF の印刷に失敗すると、SVG を作成し、以前の PDF を削除して警告を返す
      Given 作業ディレクトリに、図 `diagram.drawio` と、以前に作成した `diagram.drawio.pdf` がある
      And PDF の印刷が失敗する
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.drawio.svg"}
        """
      Then 結果の `isError` が `true` にならず、`pdf` が `null`、`pdfFailed` が `true` になる
      And 結果の `warnings` に、PDF の作成の失敗を知らせる文が 1 件ある
      And `diagram.drawio.svg` が作成され、以前の `diagram.drawio.pdf` は削除される

  @req-drawio_export-004
  Rule: drawio_export は、SVG の作成に失敗すると、ファイルを作成せずにエラーを返す

    @component-integration
    Scenario: draw.io での SVG の作成に失敗すると、export-failed のエラーを返す
      Given 作業ディレクトリに、図 `diagram.drawio` がある
      And draw.io での SVG の作成が失敗する
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.drawio.svg"}
        """
      Then 結果の `isError` が `true`、`kind` が `export-failed` になる
      And 作業ディレクトリに、SVG と PDF のどちらも作成されない

  @req-drawio_export-005
  Rule: drawio_export は、out_path の拡張子が .svg でないと、ファイルを作成せずにエラーを返す。拡張子の大文字と小文字は区別しない

    @component-integration
    Scenario: out_path に .png の拡張子を指定すると、invalid-output-extension のエラーを返す
      Given 作業ディレクトリに、図 `diagram.drawio` がある
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.png"}
        """
      Then 結果の `isError` が `true`、`kind` が `invalid-output-extension` になる
      And 作業ディレクトリに、`diagram.png` と PDF のどちらも作成されない

    @component-integration
    Scenario: out_path に大文字の .SVG の拡張子を指定すると、SVG を作成する
      Given 作業ディレクトリに、図 `diagram.drawio` がある
      When 利用者のエージェントが次の入力で `drawio_export` を実行する
        """
        {"input_path": "<作業ディレクトリ>/diagram.drawio", "out_path": "<作業ディレクトリ>/diagram.SVG"}
        """
      Then 結果の `isError` が `true` にならず、`diagram.SVG` が作成される

  @req-drawio_export-006
  Rule: drawio_export は、もし icon:// のアイコンが無いなら、ファイルを作成せずにエラーを返す

    @component-integration
    Scenario: icon://NoSuch/missing-icon のアイコンが無いと、icon-unresolved のエラーを返す
      Given `/work/flow.drawio` に、`icon://NoSuch/missing-icon` を参照する図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `isError` が `true`、`kind` が `icon-unresolved` になる
      And 結果の `detail` に、`NoSuch/missing-icon` がある
      And `/work/flow.drawio.svg` と `/work/flow.drawio.pdf` は作成されない
