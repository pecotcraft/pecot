Feature: check-entry-point-logic

  @req-check-entry-point-logic-001
  Rule: check-entry-point-logic は、pecot-workflow の `hooks/` の直下のスクリプトに、次の 5 つ以外の記述があると、commit を中止する。5 つは、ライブラリの読み込み・変数の定義・スクリプトの呼び出し・終了コードの確認・終了

    @system @scenario-check-entry-point-logic-001
    Scenario: `hooks/` の直下のスクリプトに繰り返しの処理を追加すると、commit を中止する
      Given 開発者が、pecot-workflow の `hooks/` の直下のスクリプトに、繰り返しの処理を追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したスクリプトのパスが表示される
      And 追加した行が表示される
