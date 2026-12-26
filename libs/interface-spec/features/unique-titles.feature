Feature: unique-titles

  @req-unique-titles-001
  Rule: `unique-titles` は、1 つのテストのファイルの中で、`describe` から `it` までの題をつないだ名前が重複すると、重複した名前を表示してテストの実行を失敗にする

    @component-integration
    Scenario: 同じ `describe` の中に同じ題のテストが 2 つあると、失敗して名前を表示する
      Given vitest の設定の `setupFiles` に、`unique-titles.ts` を追加している
      And テストのファイルの `describe('読む')` の中に、題が `a を読む` のテストが 2 つある
      When 開発者が、そのファイルを vitest で実行する
        """
        node "$VITEST" run
        """
      Then 「同じ題のテストが重なる」と `読む > a を読む` を表示する
      And 終了コードが 1 になる

    @component-integration
    Scenario: 別の `describe` にある同じ題のテストは、重複としない
      Given vitest の設定の `setupFiles` に、`unique-titles.ts` を追加している
      And テストのファイルの 2 つの `describe` の中に、題が `a を読む` のテストが 1 つずつある
      When 開発者が、そのファイルを vitest で実行する
        """
        node "$VITEST" run
        """
      Then 終了コードが 0 になる
