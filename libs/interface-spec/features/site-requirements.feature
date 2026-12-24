Feature: 公開サイトの要件

  @req-site-requirements-001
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
      Given 一時のリポに、`board_check` という MCP のツールとスキルがある。Feature が `board_check` の Rule に `@req-a-001` がある
      When 開発者が `interface-spec requirements --root <一時のリポ>` を実行する
        """
        pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root "$FIXTURE"
        """
      Then `board_check` と 2 つの主題を示すエラーを出力する
      And 終了コードが 1 になる

  @req-site-requirements-002
  Rule: Feature の名前が製品・MCP のツール・Action・スキル・pecot-actions のワークフローの名前と同じ要件は、そのページの「機能要件」に表示する。ほかの Feature の要件は、`.feature` を配置した project のページに、Feature の名前の見出しの下に表示する。project のページは、製品では共通仕様のページ、製品でない project では「開発ツール」にある project ごとのページにする
    製品は、`targets.json` に名前のある project にする。
    MCP のツールと Action の名前は、各製品の `generated.json` の `name` にする。
    スキルの名前は、`plugins/*/skills/<名前>/SKILL.md` のディレクトリの名前にする。
    pecot-actions のワークフローの名前は、`actions/workflows/<名前>.yml` のファイル名から `.yml` を除いた名前にする。
    `.feature` を配置した project は、`.feature` のパスに最も近い `project.json` で決める。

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
    Scenario: Feature の名前が `pecot-review` の要件を、pecot-review のページに表示する
      Given 一時のリポに `actions/workflows/pecot-review.yml` がある
      And `libs/actions/features/pecot-review.feature` の Feature の名前が `pecot-review` で、その Rule に要件の識別子がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then pecot-review のページの「機能要件」の表に、その要件の行がある
      And pecot-actions の共通仕様のページに、`pecot-review` の見出しと、その要件の行が無い

    @component-integration
    Scenario: Feature の名前が `例外処理` の要件を、pecot-tools の共通仕様のページに、`例外処理` の見出しの下に表示する
      Given 一時のリポの `plugins/pecot-tools/features/exception-handling.feature` の Feature の名前が、`例外処理` になっている
      And その Feature の Rule に、要件の識別子がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then サイトの作成が成功する
      And pecot-tools の共通仕様のページの「機能要件」に `例外処理` の見出しがあり、その下の表に、その Rule の行がある

    @component-integration
    Scenario: pecot-tools に `例外処理` と `接続方式` の Feature があると、Feature ごとに見出しと表を表示する
      Given 一時のリポの `plugins/pecot-tools/features/` に、Feature の名前が `例外処理` の `.feature` と、`接続方式` の `.feature` がある
      And どちらの Feature の Rule にも、要件の識別子がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then pecot-tools の共通仕様のページの「機能要件」に、`例外処理` と `接続方式` の見出しがある
      And それぞれの見出しの下の表に、その Feature の Rule の行だけがある

    @component-integration
    Scenario: text-rules の要件を、「開発ツール」にある text-rules のページに表示する
      Given 一時のリポの `libs/text-rules/features/` に、Feature の名前が `.feature の文の規則` の `.feature` があり、その Rule に要件の識別子がある
      And `libs/workflow-core` に `.feature` が無い
      When 開発者が、公開サイトの開発版を作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then リファレンスの「開発ツール」の一覧に、text-rules のページへのリンクがある
      And text-rules のページの「機能要件」に `.feature の文の規則` の見出しがあり、その下の表に、その Rule の文と、テストレポートへのリンクがある
      And 「開発ツール」の一覧に、要件の無い workflow-core は無い

    @component-integration
    Scenario: .githooks に要件を追加すると、「開発ツール」にある githooks のページに表示する
      Given 一時のリポの `.githooks/features/` に、要件の識別子のある Rule の `.feature` がある
      When 開発者が、公開サイトの開発版を作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then リファレンスの「開発ツール」の一覧に、githooks のページへのリンクがある
      And githooks のページの「機能要件」の表に、その Rule の文がある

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

  @req-site-requirements-003
  Rule: 公開サイトに、pecot-actions のワークフローごとのページと、ワークフローの一覧のページがある

    @component-integration
    Scenario: 4 つのワークフローのページを作成する
      Given 一時のリポの `actions/workflows/` に、`pecot-board-sync.yml` と `pecot-github-ops.yml` がある
      And 同じディレクトリに、`pecot-handoff.yml` と `pecot-review.yml` がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 題が `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` の 4 つのページがある
      And 各ページに、`pecot-review.yml` のようなワークフローのファイル名が表示される
      And pecot-actions の「ワークフロー」のページに、4 つのページへのリンクがある

  @req-site-requirements-004
  Rule: 公開サイトは、非機能要件を、「機能要件」とは別の「非機能要件」の見出しの下に表示する

    @component-integration
    Scenario: 「非機能要件」の見出しの下に、信頼性の要件を表示する
      Given pecot-tools に、Feature の名前が `外部インタフェース` の要件と、`信頼性` の要件がある
      When 利用者が、公開サイトの pecot-tools の共通仕様のページを開く
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「機能要件」の見出しの下に、`外部インタフェース` の見出しと要件の表がある
      And 「非機能要件」の見出しの下に、`信頼性` の見出しと要件の表がある
      And 「機能要件」の見出しの下に、`信頼性` の見出しは無い

    @component-integration
    Scenario: 「非機能要件」の見出しを、「開発ツール」のページにも表示する
      Given text-rules に、Feature の名前が `.feature の文の規則` の要件と、`性能` の要件がある
      When 利用者が、公開サイトの「開発ツール」にある text-rules のページを開く
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「機能要件」の見出しの下に、`.feature の文の規則` の見出しと要件の表がある
      And 「非機能要件」の見出しの下に、`性能` の見出しと要件の表がある

    @component-integration
    Scenario: 非機能要件だけのページには、「機能要件」の見出しを表示しない
      Given pecot-visual の共通仕様のページに表示する要件が、Feature の名前が `性能` の要件だけになっている
      When 利用者が、公開サイトの pecot-visual の共通仕様のページを開く
        """
        sh -c "pnpm exec tsx libs/interface-spec/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/interface-spec/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「非機能要件」の見出しの下に、`性能` の見出しと要件の表がある
      And 「機能要件」の見出しは無い
