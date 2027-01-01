Feature: check-tool-files

  @req-check-tool-files-001
  Rule: check-tool-files は、もし 1 つのファイルに 2 つ以上のツールの定義があるなら、commit を中止する

    @system-integration @scenario-check-tool-files-001
    Scenario: `slide_lint` を定義するファイルに `slide_fix` の定義を追加すると、commit を中止する
      Given pecot-visual に、`slide_lint` を定義するファイルがある
      And 開発者が、同じファイルに `slide_fix` の定義を追加している
      When 開発者が commit する
      Then commit が中止される
      And 「1 つのファイルに定義できるツールは 1 つです」が表示される
      And 違反したファイルのパスが表示される
      And そのファイルのツールの `slide_lint` と `slide_fix` が表示される

  @req-check-tool-files-002
  Rule: check-tool-files は、もしテストにツールの件数と 1 以上の数値の比較があるなら、commit を中止する

    @system-integration @scenario-check-tool-files-002
    Scenario: テストでツールの件数を 2 と比較すると、commit を中止する
      Given プラグインに、ツールの定義が 3 つある
      And 開発者が、ツールの件数を 2 と比較するテストを、プラグインに追加している
      When 開発者が commit する
      Then commit が中止される
      And 「ツールの件数は、定義から計算してください」が表示される
      And 違反した行の位置が表示される
      And 件数を比較する式が表示される

  @req-check-tool-files-003
  Rule: check-tool-files は、もしテストの名前・説明・step・コメントにプラグインのツールの総数があるなら、commit を中止する

    @system-integration @scenario-check-tool-files-003
    Scenario: ツールが 3 つあるプラグインのテストの名前に「3 個のツール」を記載すると、commit を中止する
      Given プラグインに、ツールの定義が 3 つある
      And 開発者が、「3 個のツールを返す」という名前のテストを、プラグインに追加している
      When 開発者が commit する
      Then commit が中止される
      And 「ツールの件数は、定義から計算してください」が表示される
      And 違反した行の位置が表示される
      And 「3 個のツール」が表示される
