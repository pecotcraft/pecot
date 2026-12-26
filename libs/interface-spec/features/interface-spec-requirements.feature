Feature: interface-spec requirements

  @req-interface-spec-requirements-001
  Rule: `interface-spec requirements` は、すべての project の識別子のある Rule を、Feature の名前とともに返す

    @component-integration
    Scenario: プラグイン・libs・.githooks の識別子のある Rule を返す
      Given 一時のリポに、`plugins/pecot-workflow`・`libs/actions`・`libs/text-rules`・`.githooks` の 4 つの project がある
      And 各 project の `features/` に、識別子のある Rule と、識別子の無い Rule がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then 4 つの project の識別子のある Rule だけが、JSON の配列で出力される
      And 各要件に、識別子・Rule の文・Feature の名前・場所（ファイルと Rule の行）がある

    @component-integration
    Scenario: 識別子が重なると、2 つの場所を示して終了コード 1 で終わる
      Given 一時のリポの plugins/ の 2 つの Rule に、同じ `@req-a-003` がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then 2 つの Rule の場所を示すエラーを出力する
      And 終了コードが 1 になる

    @component-integration
    Scenario: 同じ名前が 2 つの主題に当たると、名前と 2 つの主題を示して終了コード 1 で終わる
      Given 一時のリポに、`issue_check` という MCP のツールとスキルがある。Feature が `issue_check` の Rule に `@req-a-001` がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then `issue_check` と 2 つの主題を示すエラーを出力する
      And 終了コードが 1 になる
