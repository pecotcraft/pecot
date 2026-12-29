Feature: 情報セキュリティ

  @req-pecot-visual-information-security-001
  Rule: drawio_create と drawio_export は、ファイルを作成する間、図にあるテキストと外部の画像の URL を diagrams.net に送信しない

    @system-integration
    Scenario: ラベルに ZQXMARK がある図を drawio_create で変換すると、ZQXMARK を送信せずに PNG を作成する
      Given `/work/flow.drawio` に、ラベル・ページの名前・ツールチップに `ZQXMARK` を含む図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio", "out_path": "/work/flow.drawio.html"}
        """
      Then `/work/flow.drawio.png` が作成され、図が描画されている
      And diagrams.net への要求の URL・ヘッダー・本文に、`ZQXMARK` が無い

    @system-integration
    Scenario: ラベルに ZQXMARK がある図を drawio_export で書き出すと、ZQXMARK を送信せずに SVG と PDF を作成する
      Given `/work/flow.drawio` に、ラベル・ページの名前・ツールチップに `ZQXMARK` を含む図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then `/work/flow.drawio.svg` と `/work/flow.drawio.pdf` が作成される
      And diagrams.net への要求の URL・ヘッダー・本文に、`ZQXMARK` が無い

    @system-integration
    Scenario: 社内のサーバーの画像がある図を drawio_export で書き出すと、画像の URL を送信せずに、画像を SVG に埋め込む
      Given 社内のサーバーに、画像 `https://intranet.example.com/logo.png` がある
      And `/work/flow.drawio` に、この画像の URL を指定した図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then `/work/flow.drawio.svg` に、画像のデータが埋め込まれている
      And diagrams.net への要求の URL・ヘッダー・本文に、`intranet.example.com` が無い
