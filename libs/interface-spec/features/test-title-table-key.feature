Feature: test-title/table-key

  @req-test-title-table-key-001
  Rule: `test-title/table-key` は、表の行ごとに繰り返すテストの題に、vitest が行の値に置き換えないキーがあると報告する

    @component
    Scenario: キーの直後に空白がある題は、報告しない
      Given 規則 `test-title/table-key` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it.for(rows)('$name を渡すと、$expected を返す', () => {})
        """
      Then 何も報告しない

    @component
    Scenario: キーの直後にひらがなを記述した題は、そのキーを報告する
      Given 規則 `test-title/table-key` を有効にしている
      When 開発者が、次のテストのファイルを ESLint で検査する
        """
        it.for(rows)('$nameだと、止まる', () => {})
        """
      Then 「題の $'nameだと' がキーとして読めない」を含む報告が 1 件ある
