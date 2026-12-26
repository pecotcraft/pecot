Feature: check-entry-point-logic

  @req-check-entry-point-logic-001
  Rule: check-entry-point-logic は、pecot-workflow の `hooks/` の直下のスクリプトに、次の 5 つ以外の記述があると、commit を中止する。5 つは、ライブラリの読み込み・変数の定義・スクリプトの呼び出し・終了コードの確認・終了

    @system
    Scenario: hook の入口のスクリプトに `for` の文を追加すると、commit を中止する
      Given 開発者が、`plugins/pecot-workflow/hooks/` の直下のスクリプトに `for f in *; do` の行を追加している
      When 開発者が `git commit` を実行する
        """
        .githooks/pre-commit/check-entry-point-logic.sh plugins/pecot-workflow/hooks/session-start.sh
        """
      Then commit が中止される
      And `VIOLATION:` とスクリプトのパスと、追加した行が表示される
