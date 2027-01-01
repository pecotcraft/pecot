Feature: test-title/table-key

  @req-test-title-table-key-001
  Rule: `test-title/table-key` は、表の行ごとに繰り返すテストの題に、vitest が行の値に置き換えないキーがあると報告する

    @component @scenario-test-title-table-key-001
    Scenario: 題「$name を渡すと、$expected を返す」のようにキーの直後に空白を記述すると、何も報告しない
      Given 規則 `test-title/table-key` が有効になっている
      And 表の行ごとに繰り返すテストの題が、「$name を渡すと、$expected を返す」になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @scenario-test-title-table-key-002
    Scenario: 題「$nameだと、止まる」のようにキーの直後にひらがなを記述すると、「$nameだと」を報告する
      Given 規則 `test-title/table-key` が有効になっている
      And 表の行ごとに繰り返すテストの題が、「$nameだと、止まる」になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 行の値に置き換えられないキーが「$nameだと」であることだけが報告される
