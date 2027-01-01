Feature: unique-titles

  @req-unique-titles-001
  Rule: `unique-titles` は、1 つのテストのファイルの中で、`describe` から `it` までの題をつないだ名前が重複すると、重複した名前を表示してテストの実行を失敗にする

    @component-integration @scenario-unique-titles-001
    Scenario: 同じ `describe` の中に題が「a を読む」のテストが 2 つあると、重複した名前を表示して、テストの実行を失敗にする
      Given project のテストに、`unique-titles` が設定されている
      And `describe`「読む」の中に、題が「a を読む」のテストが 2 つある
      When 開発者が、テストを実行する
      Then 重複した名前として、「読む > a を読む」が表示される
      And テストの実行が失敗する

    @component-integration @scenario-unique-titles-002
    Scenario: 別の `describe` の中に題が「a を読む」のテストが 1 つずつあると、テストの実行を失敗にしない
      Given project のテストに、`unique-titles` が設定されている
      And `describe`「読む」と `describe`「書く」の中に、題が「a を読む」のテストが 1 つずつある
      When 開発者が、テストを実行する
      Then テストの実行が成功する
