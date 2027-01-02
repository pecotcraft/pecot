Feature: テストコードの検査（フック）

  @GITHOOKS-HOOK-TEST_CODE-001
  Rule: check-bats-explains は、テストレポートに説明を表示するために、本体の先頭で `explains` を呼び出していない bats のテストを含む commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-001-001
    Scenario: `explains` の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、`explains` を呼び出していない bats のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 「bats の @test の本体の先頭で explains を呼んでください」が表示される

  @GITHOOKS-HOOK-TEST_CODE-002
  Rule: check-bats-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない bats のテストを含む commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-002-001
    Scenario: Then の step の無い bats のテストを追加すると、commit を中止する
      Given 開発者が、Given と When の step だけを記載した bats のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストのファイルと名前が表示される
      And Then の step の不足が表示される

  @GITHOOKS-HOOK-TEST_CODE-003
  Rule: check-pytest-scenarios は、Given・When・Then の step を、この順に 1 つ以上ずつ記載していない pytest のテストを含む commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-003-001
    Scenario: When の step の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、Given と Then の step だけを記載した pytest のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストのファイルと名前が表示される
      And When の step の不足が表示される

  @GITHOOKS-HOOK-TEST_CODE-004
  Rule: check-pytest-titles は、`@allure.title` か、1 段落の docstring の無い pytest のテストを含む commit を中止する。テストレポートに、テストのタイトルと説明を表示するために確認する

    @system @GITHOOKS-HOOK-TEST_CODE-004-001
    Scenario: `@allure.title` の無い pytest のテストを追加すると、commit を中止する
      Given 開発者が、`@allure.title` の無い pytest のテストを追加している
      When 開発者が commit する
      Then commit が中止される
      And 違反したテストの名前が表示される
      And 「文字列を渡す @allure.title（題）が無い」が表示される

  @GITHOOKS-HOOK-TEST_CODE-005
  Rule: check-test-levels は、もしテストのファイルのテストレベルがタグで 1 つに決まらないなら、commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-005-002
    Scenario: テストレベルを指定していない vitest のテストのファイルを追加すると、commit を中止する
      Given 開発者が、タグでテストレベルを指定していない vitest のテストのファイルを追加している
      When 開発者が commit する
      Then commit が中止される
      And そのファイルのパスが表示される
      And 使用できる 4 つのテストレベルが表示される

    @system @GITHOOKS-HOOK-TEST_CODE-005-003
    Scenario: テストレベルのタグが `e2e` の bats のテストのファイルを追加すると、commit を中止する
      Given 開発者が、テストレベルのタグが `e2e` の bats のテストのファイルを追加している
      When 開発者が commit する
      Then commit が中止される
      And そのファイルのパスが表示される
      And 使用できる 4 つのテストレベルが表示される

    @system @GITHOOKS-HOOK-TEST_CODE-005-004
    Scenario: コンポーネントテストとシステムテストのタグがある pytest のテストのファイルを追加すると、commit を中止する
      Given 開発者が、コンポーネントテストとシステムテストの 2 つのタグがある pytest のテストのファイルを追加している
      When 開発者が commit する
      Then commit が中止される
      And そのファイルのパスが表示される
      And 指定された 2 つのテストレベルが表示される

  @GITHOOKS-HOOK-TEST_CODE-006
  Rule: check-test-feature は、もし機能の指定が無いテストのファイルがあるなら、commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-006-001
    Scenario: 機能の指定が無いテストのファイルを追加すると、commit を中止する
      Given 開発者が、機能の指定が無いテストのファイルを追加している
      When 開発者が commit する
      Then commit が中止される
      And ファイルのパスと、機能の指定の不足が表示される

  @GITHOOKS-HOOK-TEST_CODE-007
  Rule: check-test-feature は、もしテストのファイルに 2 つ以上の機能の指定があるなら、commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-007-001
    Scenario: `PW-MCP-ISSUE_CHECK` と `PW-MCP-PR_CHECK` を指定したテストのファイルを追加すると、commit を中止する
      Given 開発者が、機能 `PW-MCP-ISSUE_CHECK` と `PW-MCP-PR_CHECK` を指定したテストのファイルを追加している
      When 開発者が commit する
      Then commit が中止される
      And ファイルのパスと、2 つの機能の識別子が表示される

  @GITHOOKS-HOOK-TEST_CODE-008
  Rule: check-test-feature は、もしテストのファイルが指定した機能の `.feature` が無いなら、commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-008-001
    Scenario: `.feature` が無い機能 `CI-WORKFLOW-RELEASES` を指定したテストのファイルを追加すると、commit を中止する
      Given 開発者が、`.feature` の無い機能 `CI-WORKFLOW-RELEASES` を指定したテストのファイルを追加している
      When 開発者が commit する
      Then commit が中止される
      And ファイルのパスと、`CI-WORKFLOW-RELEASES` が表示される

    @system @GITHOOKS-HOOK-TEST_CODE-008-002
    Scenario: テストのファイルが指定している機能の `.feature` を削除すると、commit を中止する
      Given テストのファイルが、機能 `CI-WORKFLOW-RELEASE` を指定している
      And 開発者が、その機能の `.feature` を削除している
      When 開発者が commit する
      Then commit が中止される
      And テストのファイルのパスと、`CI-WORKFLOW-RELEASE` が表示される

  @GITHOOKS-HOOK-TEST_CODE-009
  Rule: check-test-levels は、もしシステム統合テストのファイルが target の設定に記載されていないなら、commit を中止する

    @system @GITHOOKS-HOOK-TEST_CODE-009-001
    Scenario: target の設定に記載していないシステム統合テストのファイルを追加すると、commit を中止する
      Given 開発者が、タグでシステム統合テストを指定した vitest のテストのファイルを追加している
      And どの target の設定にも、そのファイルの記載が無い
      When 開発者が commit する
      Then commit が中止される
      And そのファイルのパスが表示される
      And target の設定への記載の不足が表示される
