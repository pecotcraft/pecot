Feature: interface-spec requirements

  @req-interface-spec-requirements-001
  Rule: `interface-spec requirements` は、すべての project の識別子のある Rule を、Feature の名前とともに返す

    @system-integration @scenario-interface-spec-requirements-001
    Scenario: プラグイン・ライブラリ・git の hook の project に識別子のある Rule があると、どの project の Rule も要件の一覧に表示する
      Given リポジトリに、pecot-workflow・pecot-actions・text-rules・githooks の 4 つの project がある
      And どの project にも、識別子のある Rule がある
      And どの project にも、識別子の無い Rule がある
      When 開発者が、要件の一覧を取得する
      Then 要件の一覧に、4 つの project の識別子のある Rule だけが表示される
      And どの要件にも、識別子・Rule の文・Feature の名前・Rule の場所が表示される

    @system @scenario-interface-spec-requirements-002
    Scenario: 2 つの Rule に同じ識別子があると、2 つの Rule の場所を報告する
      Given pecot-workflow の Rule と pecot-visual の Rule に、同じ識別子がある
      When 開発者が、要件の一覧を取得する
      Then 識別子の重複が、2 つの Rule の場所とともに報告される
      And 要件の一覧の取得が失敗する

    @system @scenario-interface-spec-requirements-003
    Scenario: MCP のツールとスキルの名前がどちらも `issue_check` だと、名前の重複を報告する
      Given pecot-workflow に、名前が `issue_check` の MCP のツールがある
      And pecot-workflow に、名前が `issue_check` のスキルがある
      And 名前が `issue_check` の Feature に、識別子のある Rule がある
      When 開発者が、要件の一覧を取得する
      Then `issue_check` が MCP のツールとスキルの両方の名前であることが報告される
      And 要件の一覧の取得が失敗する
