Feature: 公開サイトの要件
  利用者は、公開サイトの要件のページで、計画で合意した振る舞いと、その振る舞いを確かめたテストの結果をたどりたい

  @req-018
  Rule: `interface-spec requirements` は、識別子を付与した配布物（plugins/・actions/）の Rule だけを返す

    @component-integration
    Scenario: 識別子の無い Rule・Rule の外の Scenario・libs/ の Rule を返さない
      Given 一時のリポの plugins/・actions/・libs/ に、識別子のある Rule・無い Rule・Rule の外の Scenario がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then plugins/ と actions/ の識別子のある Rule だけが、JSON の配列で出力される
      And 各要件に、`.feature` のある nx project の名前がある
      And 各シナリオに、名前・テストレベル・eval の有無がある

    @component-integration
    Scenario: シナリオのテストレベルは、Feature と Rule のタグを受け継ぐ
      Given Feature に `@system`、識別子のある Rule に `@eval` があり、その配下の Scenario にはタグが無い
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then その Scenario のテストレベルが `system`、eval の有無が真になる

    @component-integration
    Scenario: 識別子が重なると、2 つの場所を示して終了コード 1 で終わる
      Given 一時のリポの plugins/ の 2 つの Rule に、同じ `@req-003` がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then 2 つの Rule の場所を示すエラーを出力する
      And 終了コードが 1 になる

  @req-019
  Rule: 要件のページは、プラグインと Action ごとに要件を表示し、テストレポートの絞り込みへリンクする

    @component-integration
    Scenario: 要件の識別子・Rule の文・シナリオとテストレベル・テストレポートへのリンクを表示する
      Given pecot-workflow の `@req-001` の要件に、システムテストのシナリオが 1 つある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        PECOT_SITE_SIDE=dev uv run --locked --project libs/interface-spec/docs sphinx-build -b html "$SOURCE" "$OUTPUT"
        """
      Then pecot-workflow の要件のページに、`req-001`・Rule の文・シナリオの名前・「システムテスト」が表示される
      And その要件に、`test-report/index.html?tags=%40req-001` へのリンクがある

    @component
    Scenario: 結果の無い要件にだけ「テストの結果がありません」と表示する
      Given 要件のページに `req-001` と `req-002` があり、`test-report/requirements.json` が `{"req-001": 2}` になっている
      When 利用者が要件のページを開く
        """
        requirements.js が test-report/requirements.json を読む
        """
      Then `req-002` に「テストの結果がありません」と表示される
      And `req-001` には表示されない

    @component
    Scenario: `requirements.json` を読めないときは、どの要件にもリンクだけを表示する
      Given 要件のページに `req-001` と `req-002` があり、`test-report/requirements.json` を読めない
      When 利用者が要件のページを開く
        """
        requirements.js が test-report/requirements.json を読む
        """
      Then どちらの要件にも「テストの結果がありません」は表示されず、リンクだけが表示される
