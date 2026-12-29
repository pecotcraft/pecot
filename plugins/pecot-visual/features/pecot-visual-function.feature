Feature: 機能

  @req-pecot-visual-function-001
  Rule: drawio_create と drawio_export は、.drawio ファイルの icon:// の参照を、アイコンの画像のデータに変換する

    @component-integration
    Scenario: icon:// の参照がある図を drawio_create で変換すると、アイコンの画像のデータを含む URL を返す
      Given `/work/flow.drawio` に、pecot-visual に同梱のアイコンを `icon://` で参照する図が保存されている
      When エージェントが `drawio_create` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then 結果の `url` に含まれる図では、`icon://` の参照がすべてアイコンの画像のデータに変換されている

    @system-integration
    Scenario: icon:// の参照がある図を drawio_export で書き出すと、アイコンの画像のデータを含む SVG を作成する
      Given `/work/flow.drawio` に、pecot-visual に同梱のアイコンを `icon://` で参照する図が保存されている
      When エージェントが `drawio_export` を次の入力で呼び出す
        """
        {"input_path": "/work/flow.drawio"}
        """
      Then `/work/flow.drawio.svg` では、`icon://` の参照がすべてアイコンの画像のデータに変換されている
