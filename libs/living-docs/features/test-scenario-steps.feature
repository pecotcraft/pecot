Feature: test-scenario/steps

  @req-test-scenario-steps-001
  Rule: `test-scenario/steps` は、テストが Given・When・Then のステップを、この順に 1 つ以上ずつ持たないと報告する

    @component @scenario-test-scenario-steps-001
    Scenario: テストに Given・When・Then のステップがこの順にあると、何も報告しない
      Given 規則 `test-scenario/steps` が有効になっている
      And テストに、Given・When・Then のステップが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @scenario-test-scenario-steps-002
    Scenario: テストに Then のステップが無いと、Then のステップの不足を報告する
      Given 規則 `test-scenario/steps` が有効になっている
      And テストに、Given と When のステップだけが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 不足しているステップとして、Then だけが報告される

    @component @scenario-test-scenario-steps-003
    Scenario: When のステップが Given のステップより前にあると、ステップの順序を報告する
      Given 規則 `test-scenario/steps` が有効になっている
      And テストに、When・Given・Then のステップが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then ステップの順序が When・Given・Then になっていることだけが報告される

  @req-test-scenario-steps-002
  Rule: `test-scenario/steps` は、テストが呼び出す関数の中のステップも数え、中を確認できない関数は、名前を報告に含める

    @component @scenario-test-scenario-steps-004
    Scenario: 同じファイルの関数の中に Given・When・Then のステップがこの順にあると、何も報告しない
      Given 規則 `test-scenario/steps` が有効になっている
      And テストが、同じファイルの関数だけを呼び出している
      And その関数の中に、Given・When・Then のステップが、この順にある
      When 開発者が、テストのファイルを ESLint で検査する
      Then 何も報告されない

    @component @scenario-test-scenario-steps-005
    Scenario: テストがほかのファイルの関数 runCase だけを呼び出すと、runCase の名前を報告に含める
      Given 規則 `test-scenario/steps` が有効になっている
      And テストが、ほかのファイルの関数 runCase だけを呼び出している
      When 開発者が、テストのファイルを ESLint で検査する
      Then 不足しているステップとして、Given・When・Then が報告される
      And 中を確認できない関数として、runCase の名前が報告に含まれる
