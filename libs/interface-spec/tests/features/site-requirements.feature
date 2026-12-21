Feature: 公開サイトの要件
  利用者は、公開サイトの各コマンド・Action・製品のページの「機能要件」の表で、計画で合意した振る舞いと、その振る舞いを確かめたテストの結果をたどりたい

  @req-site-requirements-001
  Rule: `interface-spec requirements` は、配布物の識別子のある Rule を、Feature の名前とともに返す

    @component-integration
    Scenario: 識別子の無い Rule・Rule の外の Scenario・libs/ の Rule を返さない
      Given 一時のリポの plugins/・actions/・libs/ に、識別子のある Rule・無い Rule・Rule の外の Scenario がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then plugins/ と actions/ の識別子のある Rule だけが、JSON の配列で出力される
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
    Scenario: Feature の名前がどの主題にも当たらない要件は、場所と Feature の名前を示して終了コード 1 で終わる
      Given 一時のリポの plugins/ の `.feature` の Feature が `スライドの pptx への変換` で、その Rule に `@req-a-003` がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then `<ファイル>:<行>` と Feature の名前を示すエラーを出力する
      And 終了コードが 1 になる

    @component-integration
    Scenario: 同じ名前が 2 つの主題に当たると、名前と 2 つの主題を示して終了コード 1 で終わる
      Given 一時のリポに、`board_check` という MCP のツールとスキルがある。Feature が `board_check` の Rule に `@req-a-001` がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then `board_check` と 2 つの主題を示すエラーを出力する
      And 終了コードが 1 になる

  @req-site-requirements-002
  Rule: 要件は、Feature の名前と同じ主題のページの「機能要件」の表に出る
    主題の名前は次のとおり。
    製品は `targets.json` の名前にする。
    MCP のツールと Action は、各製品の `generated.json` の `name` にする。
    スキルは、`plugins/*/skills/<名前>/SKILL.md` のディレクトリの名前にする。

    @component-integration
    Scenario: ファイル名を含む識別子の要件が、そのツールのページの表に出て、その識別子のテストのリンクが表示される
      Given 一時のリポの `a.feature` の Feature が `aws_s3_ls` で、その Rule に `@req-a-001` がある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then aws_s3_ls のページの「機能要件」の表に、`req-a-001`・Rule の文・`test-report/index.html?tags=%40req-a-001` へのリンクの行がある
      And その表に、定義書の振る舞いの項目の行は無い

    @component-integration
    Scenario: Feature の名前が Action なら、その Action のページの表に要件の行が出る
      Given 一時のリポの `.feature` の Feature が `github ops` で、その Rule に `@req-a-001` がある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then github ops の Action のページの「機能要件」の表に、`req-a-001`・Rule の文・テストレポートへのリンクの行がある

    @component-integration
    Scenario: Feature の名前が製品なら、その製品の共通仕様のページの表に要件の行が出る
      Given 一時のリポに、Feature が `pecot-tools` の `@req-a-001` の Rule と、Feature が `pecot-actions` の `@req-a-002` の Rule がある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then pecot-tools の共通仕様のページの「機能要件」の表に `req-a-001` の行があり、pecot-actions の共通仕様のページの表に `req-a-002` の行がある

    @component-integration
    Scenario: 要件の無い主題のページには、「機能要件」の見出しと表が出ない
      Given 定義書に振る舞いの項目のある MCP のツールと製品があり、それを Feature の名前にした `@req` の Rule が無い
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then サイトの作成が成功する
      And そのツールのページと製品の共通仕様のページに、「機能要件」の見出しと表が無い

    @component-integration
    Scenario: スキルの名前の Feature の要件では、サイトの作成が止まらない
      Given Feature が `w-quick` で、`plugins/pecot-workflow/skills/w-quick/SKILL.md` があり、その Rule に `@req-a-001` がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then サイトの作成が成功する
      And どのページの「機能要件」の表にも `req-a-001` は出ない

    @component-integration
    Scenario: Feature の名前がどの主題にも当たらない要件で、サイトの作成が止まる
      Given Feature が `スライドの pptx への変換` で、その Rule に `@req-a-003` がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then `<ファイル>:<行>` と Feature の名前を示して、サイトの作成が失敗する

    @component-integration
    Scenario: テストレポートを公開していない側では、リンクの列と「テストの結果がありません」を出さない
      Given Feature が `aws_s3_ls` の Rule に `@req-a-001` がある
      When 開発者が、テストレポートの無い側（PR 版）として定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=pr PECOT_SITE_PR=1 uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then aws_s3_ls のページの「機能要件」の表に `req-a-001` と Rule の文の行があり、テストの列と `requirements.json` を読む印が無い

    @component
    Scenario: 結果の無い要件にだけ「テストの結果がありません」と表示する
      Given コマンドのページの「機能要件」の表に `req-a-001` と `req-a-002` があり、`test-report/requirements.json` が `{"req-a-001": 2}` になっている
      When 利用者がそのページを開く
        """
        requirements.js が test-report/requirements.json を読む
        """
      Then `req-a-002` に「テストの結果がありません」と表示される
      And `req-a-001` には表示されない

    @component
    Scenario: `requirements.json` を読めないときは、どの要件にもリンクだけを表示する
      Given コマンドのページの「機能要件」の表に `req-a-001` と `req-a-002` があり、`test-report/requirements.json` を読めない
      When 利用者がそのページを開く
        """
        requirements.js が test-report/requirements.json を読む
        """
      Then どちらの要件にも「テストの結果がありません」は表示されず、リンクだけが表示される
