Feature: test-description/required

  @req-test-description-required-001
  Rule: `test-description/required` は、テストが本体の先頭で `explains` に説明の文を渡していないと報告する

    @component @scenario-test-description-required-001
    Scenario: テストの本体の先頭に説明の文「合計を確認する」があると、何も報告しない
      Given 規則 `test-description/required` が有効になっている
      And テストの本体の先頭に、説明の文「合計を確認する」がある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @scenario-test-description-required-002
    Scenario: テストに説明の文が無いと、説明の文が無いことを報告する
      Given 規則 `test-description/required` が有効になっている
      And テストに、説明の文が無い
      When 開発者が、テストのファイルを ESLint で検査する
      Then 説明の文が無いことだけが報告される

    @component @scenario-test-description-required-003
    Scenario: 説明の文がほかの処理の後にあると、説明の文の位置が本体の先頭でないことを報告する
      Given 規則 `test-description/required` が有効になっている
      And テストの本体で、説明の文が、ほかの処理の後にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 説明の文の位置が本体の先頭でないことが報告される

    @component @scenario-test-description-required-004
    Scenario: 説明の文を変数で指定すると、説明の文が文字列で記載されていないことを報告する
      Given 規則 `test-description/required` が有効になっている
      And テストの本体の先頭で、説明の文が変数で指定されている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 説明の文が文字列で記載されていないことだけが報告される
