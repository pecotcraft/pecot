Feature: lint（テストコードの規則）

  @LIVING_DOCS-COMMAND-LINT-001
  Rule: `test-description/required` は、テストが本体の先頭で `explains` に説明の文を渡していないと報告する

    @component @LIVING_DOCS-COMMAND-LINT-001-001
    Scenario: テストの本体の先頭に説明の文「合計を確認する」があると、何も報告しない
      Given 規則 `test-description/required` が有効になっている
      And テストの本体の先頭に、説明の文「合計を確認する」がある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @LIVING_DOCS-COMMAND-LINT-001-002
    Scenario: テストに説明の文が無いと、説明の文が無いことを報告する
      Given 規則 `test-description/required` が有効になっている
      And テストに、説明の文が無い
      When 開発者が、テストのファイルを ESLint で検査する
      Then 説明の文が無いことだけが報告される

    @component @LIVING_DOCS-COMMAND-LINT-001-003
    Scenario: 説明の文がほかの処理の後にあると、説明の文の位置が本体の先頭でないことを報告する
      Given 規則 `test-description/required` が有効になっている
      And テストの本体で、説明の文が、ほかの処理の後にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 説明の文の位置が本体の先頭でないことが報告される

    @component @LIVING_DOCS-COMMAND-LINT-001-004
    Scenario: 説明の文を変数で指定すると、説明の文が文字列で記載されていないことを報告する
      Given 規則 `test-description/required` が有効になっている
      And テストの本体の先頭で、説明の文が変数で指定されている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 説明の文が文字列で記載されていないことだけが報告される

  @LIVING_DOCS-COMMAND-LINT-002
  Rule: `test-scenario/steps` は、テストが Given・When・Then のステップを、この順に 1 つ以上ずつ持たないと報告する

    @component @LIVING_DOCS-COMMAND-LINT-002-001
    Scenario: テストに Given・When・Then のステップがこの順にあると、何も報告しない
      Given 規則 `test-scenario/steps` が有効になっている
      And テストに、Given・When・Then のステップが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @LIVING_DOCS-COMMAND-LINT-002-002
    Scenario: テストに Then のステップが無いと、Then のステップの不足を報告する
      Given 規則 `test-scenario/steps` が有効になっている
      And テストに、Given と When のステップだけが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 不足しているステップとして、Then だけが報告される

    @component @LIVING_DOCS-COMMAND-LINT-002-003
    Scenario: When のステップが Given のステップより前にあると、ステップの順序を報告する
      Given 規則 `test-scenario/steps` が有効になっている
      And テストに、When・Given・Then のステップが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then ステップの順序が When・Given・Then になっていることだけが報告される

  @LIVING_DOCS-COMMAND-LINT-003
  Rule: `test-scenario/steps` は、テストが呼び出す関数の中のステップも数え、中を確認できない関数は、名前を報告に含める

    @component @LIVING_DOCS-COMMAND-LINT-003-001
    Scenario: 同じファイルの関数の中に Given・When・Then のステップがこの順にあると、何も報告しない
      Given 規則 `test-scenario/steps` が有効になっている
      And テストが、同じファイルの関数だけを呼び出している
      And その関数の中に、Given・When・Then のステップが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @LIVING_DOCS-COMMAND-LINT-003-002
    Scenario: テストがほかのファイルの関数 runCase だけを呼び出すと、runCase の名前を報告に含める
      Given 規則 `test-scenario/steps` が有効になっている
      And テストが、ほかのファイルの関数 runCase だけを呼び出している
      When 開発者が、テストのファイルを ESLint で検査する
      Then 不足しているステップとして、Given・When・Then が報告される
      And 中を確認できない関数として、runCase の名前が報告に含まれる

  @LIVING_DOCS-COMMAND-LINT-004
  Rule: `test-title/table-key` は、表の行ごとに繰り返すテストの題に、vitest が行の値に置き換えないキーがあると報告する

    @component @LIVING_DOCS-COMMAND-LINT-004-001
    Scenario: 題「$name を渡すと、$expected を返す」のようにキーの直後に空白を記述すると、何も報告しない
      Given 規則 `test-title/table-key` が有効になっている
      And 表の行ごとに繰り返すテストの題が、「$name を渡すと、$expected を返す」になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @LIVING_DOCS-COMMAND-LINT-004-002
    Scenario: 題「$nameだと、止まる」のようにキーの直後にひらがなを記述すると、「$nameだと」を報告する
      Given 規則 `test-title/table-key` が有効になっている
      And 表の行ごとに繰り返すテストの題が、「$nameだと、止まる」になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 行の値に置き換えられないキーが「$nameだと」であることだけが報告される

  @LIVING_DOCS-COMMAND-LINT-005
  Rule: `interface-spec/describe-title` は、テストのファイルのいちばん外側の `describe` の題が、インタフェース定義書にあるツールの名前でないと報告する

    @component @LIVING_DOCS-COMMAND-LINT-005-001
    Scenario: 題がインタフェース定義書にあるツールの名前 alpha_tool だと、何も報告しない
      Given インタフェース定義書に、ツール alpha_tool がある
      And いちばん外側の `describe` の題が、alpha_tool になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @LIVING_DOCS-COMMAND-LINT-005-002
    Scenario: 題がインタフェース定義書に無い名前 unknown_tool だと、その題を報告する
      Given インタフェース定義書に、ツール unknown_tool が無い
      And いちばん外側の `describe` の題が、unknown_tool になっている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 題 unknown_tool がインタフェース定義書に無いことだけが報告される

    @component @LIVING_DOCS-COMMAND-LINT-005-003
    Scenario: 題を変数で指定すると、題が文字列で記載されていないことを報告する
      Given インタフェース定義書に、ツール alpha_tool がある
      And いちばん外側の `describe` の題が、変数で指定されている
      When 開発者が、テストのファイルを ESLint で検査する
      Then 題が文字列で記載されていないことだけが報告される
