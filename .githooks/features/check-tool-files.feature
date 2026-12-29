Feature: check-tool-files

  @req-check-tool-files-001
  Rule: check-tool-files は、もし 1 つのファイルに 2 つ以上のツールの定義があるなら、commit を中止する

    @system-integration
    Scenario: `slide_lint` を定義するファイルに `slide_fix` の定義を追加すると、commit を中止する
      Given `plugins/pecot-visual/cli/src/mcp/tools/slide-lint.ts` に、`slide_lint` の定義がある
      And 開発者が、同じファイルに `slide_fix` の定義を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-tool-files.mjs
        """
      Then commit が中止される
      And 「1 つのファイルに定義できるツールは 1 つです」が表示される
      And ファイルのパスと、`slide_lint` と `slide_fix` が表示される

  @req-check-tool-files-002
  Rule: check-tool-files は、もしテストにツールの件数と 1 以上の数値の比較があるなら、commit を中止する

    @system-integration
    Scenario: ツールが 3 つあるプラグインのテストに `expect(tools).toHaveLength(2)` を追加すると、commit を中止する
      Given プラグインに、ツールの定義が 3 つある
      And 開発者が、プラグインのテストに `expect(tools).toHaveLength(2)` を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-tool-files.mjs
        """
      Then commit が中止される
      And 「ツールの件数は、定義から計算してください」が表示される
      And テストのファイルのパスと行の番号と、`expect(tools).toHaveLength(2)` が表示される

  @req-check-tool-files-003
  Rule: check-tool-files は、もしテストの名前・説明・step・コメントにプラグインのツールの総数があるなら、commit を中止する

    @system-integration
    Scenario: ツールが 3 つあるプラグインのテストの名前に「3 個のツール」を記載すると、commit を中止する
      Given プラグインに、ツールの定義が 3 つある
      And 開発者が、プラグインのテストに「3 個のツールを返す」という名前のテストを追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-tool-files.mjs
        """
      Then commit が中止される
      And 「ツールの件数は、定義から計算してください」が表示される
      And テストのファイルのパスと行の番号と、「3 個のツール」が表示される
