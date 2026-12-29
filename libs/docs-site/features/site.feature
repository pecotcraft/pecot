Feature: ドキュメントサイト

  @req-site-001
  Rule: 利用者は、ドキュメントサイトで、MCP のツール・action・pecot-actions のワークフローの使い方を、それぞれのページで確認できる

    @component-integration
    Scenario: 4 つのワークフローのページを作成する
      Given 一時のリポの `actions/workflows/` に、`pecot-board-sync.yml` と `pecot-github-ops.yml` がある
      And 同じディレクトリに、`pecot-handoff.yml` と `pecot-review.yml` がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 題が `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` の 4 つのページがある
      And 各ページに、`pecot-review.yml` のようなワークフローのファイル名が表示される
      And pecot-actions の「ワークフロー」のページに、4 つのページへのリンクがある

    @system-integration
    Scenario: MCP のツールのページに、使用例・引数・出力・エラーを、この順に表示する
      Given 開発版として作成したドキュメントサイトがある
      And 定義書の MCP のツール `issue_check` に、使用例・引数・出力・エラーがある
      When 利用者が、MCP のツール `issue_check` のページを開く
        """
        _generated/pecot-workflow/issue_check.html
        """
      Then ページの見出しに、「使用例」「引数」「出力」「エラー」が、この順にある
      And 「引数」の節に、定義書の `issue_check` のすべての引数の名前がある

    @system-integration
    Scenario: action のページに、使用例・入力・出力・エラーを、この順に表示する
      Given 開発版として作成したドキュメントサイトがある
      And 定義書の action `board sync` に、使用例・入力・出力・エラーがある
      When 利用者が、action `board sync` のページを開く
        """
        _generated/pecot-actions/board-sync.html
        """
      Then ページの見出しに、「使用例」「入力」「出力」「エラー」が、この順にある

    @system-integration
    Scenario: MCP のツールのページの右側に、ツールの ID と、製品の名前と、インタフェースの種類を表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px の画面で、MCP のツール `issue_check` のページを開く
        """
        _generated/pecot-workflow/issue_check.html
        """
      Then ページの右側に、ID `PW-ISSUE-CHECK` と、Group `pecot-workflow` と、Interface `MCP` を表示する

    @system-integration
    Scenario: 製品ごとのツールの一覧のページから、定義書のすべてのツールと action のページへ移動できる
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、製品ごとのツールの一覧のページを開く
        """
        reference/tools/pecot-actions-tools.html
        reference/tools/pecot-tools-tools.html
        reference/tools/pecot-visual-tools.html
        reference/tools/pecot-workflow-tools.html
        """
      Then どの一覧にも、その製品の定義書のすべてのツールと action へのリンクがある
      And どのリンクの先にも、ページがある

  @req-site-002
  Rule: ドキュメントサイトは、Feature の名前が製品・ツール・スキル・action・ワークフローの名前と同じ要件を、そのページの「機能要件」に表示する
    製品は、`targets.json` に名前のある project にする。
    ツールと action の名前は、各製品の `generated.json` の `name` にする。
    スキルの名前は、`plugins/*/skills/<名前>/SKILL.md` のディレクトリの名前にする。
    ワークフローの名前は、`actions/workflows/<名前>.yml` のファイル名から `.yml` を除いた名前にする。

    @component-integration
    Scenario: ファイル名を含む識別子の要件を、そのツールのページの表に、`REQ-` と番号だけの ID で表示する
      Given 一時のリポの `a.feature` の Feature が `aws_s3_ls` で、その Rule に `@req-a-001` がある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then aws_s3_ls のページの「機能要件」の表に、`test-report/index.html?tags=%40req-a-001` へのリンクの `REQ-001` と、Rule の文の行がある
      And その表の列は、「ID」と「要件」だけになっている
      And その表の前に、「ID のリンクから、テストの結果を確認できます。」と表示する
      And その表に、定義書の振る舞いの項目の行は無い

    @component-integration
    Scenario: Feature の名前が Action なら、その Action のページの表に要件の行が出る
      Given 一時のリポの `.feature` の Feature が `github ops` で、その Rule に `@req-a-001` がある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then github ops の Action のページの「機能要件」の表に、テストレポートへのリンクの `REQ-001` と、Rule の文の行がある

    @component-integration
    Scenario: Feature の名前が製品なら、その製品の共通仕様のページの表に要件の行が出る
      Given 一時のリポに、Feature が `pecot-tools` の `@req-a-001` の Rule と、Feature が `pecot-actions` の `@req-a-002` の Rule がある
      When 開発者が、テストレポートを公開している側のサイトとして定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then pecot-tools の共通仕様のページの「機能要件」の表に `req-a-001` の行があり、pecot-actions の共通仕様のページの表に `req-a-002` の行がある

    @component-integration
    Scenario: 要件の無い主題のページには、「機能要件」の見出しと表が出ない
      Given 定義書に振る舞いの項目のある MCP のツールと製品があり、それを Feature の名前にした `@req` の Rule が無い
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then サイトの作成が成功する
      And そのツールのページと製品の共通仕様のページに、「機能要件」の見出しと表が無い

    @component-integration
    Scenario: `w-active.feature` に `REQ-001` と `REQ-002` の要件があると、w-active のページの「機能要件」に 2 件を表示する
      Given 一時のリポの `w-active.feature` に、`REQ-001` と `REQ-002` の要件がある
      When 利用者が、ドキュメントサイトのスキル `w-active` のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「機能要件」の表に、`REQ-001` の行と `REQ-002` の行が表示される

    @component-integration
    Scenario: Feature の名前が `pecot-review` の要件を、pecot-review のページに表示する
      Given 一時のリポに `actions/workflows/pecot-review.yml` がある
      And `libs/actions/features/pecot-review.feature` の Feature の名前が `pecot-review` で、その Rule に要件の識別子がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then pecot-review のページの「機能要件」の表に、その要件の行がある
      And pecot-actions の共通仕様のページに、`pecot-review` の見出しと、その要件の行が無い

    @component-integration
    Scenario: テストレポートを公開していない側では、番号のリンクと「テストの結果がありません」を表示しない
      Given Feature が `aws_s3_ls` の Rule に `@req-a-001` がある
      When 開発者が、テストレポートの無い側（PR 版）として定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=pr PECOT_SITE_PR=1 uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then aws_s3_ls のページの「機能要件」の表に、リンクの無い `REQ-001` と Rule の文の行があり、`requirements.json` を読む印が無い
      And そのページに、「ID のリンクから、テストの結果を確認できます。」と表示しない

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

  @req-site-014
  Rule: ドキュメントサイトは、名前がどのページの名前とも異なる Feature の要件を、`.feature` を配置した project のページの、Feature の名前の見出しの下に表示する
    `.feature` を配置した project は、`.feature` のパスに最も近い `project.json` で決める。
    project のページは、製品では共通仕様のページ、製品でない project では「開発者向け」にある project ごとのページにする。

    @component-integration
    Scenario: Feature の名前が `例外処理` の要件を、pecot-tools の共通仕様のページに、`例外処理` の見出しの下に表示する
      Given 一時のリポの `plugins/pecot-tools/features/exception-handling.feature` の Feature の名前が、`例外処理` になっている
      And その Feature の Rule に、要件の識別子がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then サイトの作成が成功する
      And pecot-tools の共通仕様のページの「機能要件」に `例外処理` の見出しがあり、その下の表に、その Rule の行がある

    @component-integration
    Scenario: pecot-tools に `例外処理` と `接続方式` の Feature があると、Feature ごとに見出しと表を表示する
      Given 一時のリポの `plugins/pecot-tools/features/` に、Feature の名前が `例外処理` の `.feature` と、`接続方式` の `.feature` がある
      And どちらの Feature の Rule にも、要件の識別子がある
      When 開発者が定義書のサイトを作成する
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then pecot-tools の共通仕様のページの「機能要件」に、`例外処理` と `接続方式` の見出しがある
      And それぞれの見出しの下の表に、その Feature の Rule の行だけがある

    @component-integration
    Scenario: text-rules の要件を、「開発者向け」にある text-rules のページに表示する
      Given 一時のリポの `libs/text-rules/features/` に、Feature の名前が `.feature の文の規則` の `.feature` があり、その Rule に要件の識別子がある
      And `libs/workflow-core` に `.feature` が無い
      And 開発者が、一時のリポからドキュメントサイトを作成している
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      When 利用者が、作成したサイトの「開発者向け」のページを開く
        """
        developers/index.html
        """
      Then 本文の一覧に、text-rules のページへのリンクがある
      And text-rules のページの「機能要件」に `.feature の文の規則` の見出しがあり、その下の表に、その Rule の文と、テストレポートへのリンクがある
      And 本文の一覧に、要件の無い workflow-core は無い

    @component-integration
    Scenario: リファレンスのページの本文の一覧に、text-rules のページを表示しない
      Given 一時のリポの `libs/text-rules/features/` に、Feature の名前が `.feature の文の規則` の `.feature` があり、その Rule に要件の識別子がある
      And 開発者が、一時のリポからドキュメントサイトを作成している
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      When 利用者が、作成したサイトのリファレンスのページを開く
        """
        reference/index.html
        """
      Then 本文の一覧に、pecot-tools のページへのリンクがある
      And 本文の一覧に、text-rules のページへのリンクは無い

    @component-integration
    Scenario: .githooks に要件を追加すると、「開発者向け」にある githooks のページに表示する
      Given 一時のリポの `.githooks/features/` に、要件の識別子のある Rule の `.feature` がある
      And 開発者が、一時のリポからドキュメントサイトを作成している
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      When 利用者が、作成したサイトの「開発者向け」のページを開く
        """
        developers/index.html
        """
      Then 本文の一覧に、githooks のページへのリンクがある
      And githooks のページの「機能要件」の表に、その Rule の文がある

    @system-integration
    Scenario: 分割した 2 つの project の要件を、それぞれの project のページに表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、「開発者向け」のページを開く
        """
        developers/index.html
        """
      Then 本文の一覧に、docs-site のページと living-docs のページへのリンクがある
      And 本文の一覧に、interface-spec のページへのリンクは無い

  @req-site-015
  Rule: ドキュメントサイトは、スキルのページで、eval のある要件の ID だけに、テストレポートへのリンクを付ける

    @component-integration
    Scenario: `REQ-001` だけに eval があると、`REQ-001` だけをテストレポートへのリンクにする
      Given 一時のリポの `w-active.feature` の `REQ-001` の要件に、eval のシナリオがある
      And 一時のリポの `w-active.feature` の `REQ-002` の要件に、シナリオが無い
      When 利用者が、開発版のドキュメントサイトのスキル `w-active` のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then `REQ-001` がテストレポートにある `REQ-001` の結果へのリンクになっている
      And `REQ-002` がリンクの無い文字で表示される
      And 「機能要件」の表の前に、「ID のリンクから、eval の結果を確認できます。リンクの無い要件に、eval はありません。」が表示される

    @component-integration
    Scenario: PR 版のサイトで `w-active` のページを開くと、`REQ-001` をテキストで表示する
      Given 一時のリポの `w-active.feature` の `REQ-001` の要件に、eval のシナリオがある
      And PR 版のサイトに、テストレポートが無い
      When 利用者が、PR 版のドキュメントサイトのスキル `w-active` のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=pr PECOT_SITE_PR=1 uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then `REQ-001` がリンクの無い文字で表示される
      And 「機能要件」の表の前に、ID のリンクの説明が表示されない

  @req-site-016
  Rule: ドキュメントサイトは、もしスキルのすべての要件に eval が無いなら、そのスキルのページに、eval が存在しないことを表示する

    @component-integration
    Scenario: w-breakdown のすべての要件に eval が無いと、w-breakdown のページに、eval が存在しないことを表示する
      Given 一時のリポの `w-breakdown.feature` のすべての要件に、eval のシナリオが無い
      When 利用者が、ドキュメントサイトのスキル `w-breakdown` のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && PECOT_SITE_SIDE=dev uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「機能要件」の表の前に、「このスキルに eval はありません。」が表示される

  @req-site-003
  Rule: ドキュメントサイトは、非機能要件を、「機能要件」とは別の「非機能要件」の見出しの下に表示する

    @component-integration
    Scenario: 「非機能要件」の見出しの下に、信頼性の要件を表示する
      Given pecot-tools に、Feature の名前が `外部インタフェース` の要件と、`信頼性` の要件がある
      When 利用者が、ドキュメントサイトの pecot-tools の共通仕様のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「機能要件」の見出しの下に、`外部インタフェース` の見出しと要件の表がある
      And 「非機能要件」の見出しの下に、`信頼性` の見出しと要件の表がある
      And 「機能要件」の見出しの下に、`信頼性` の見出しは無い

    @component-integration
    Scenario: 「非機能要件」の見出しを、「開発者向け」のページにも表示する
      Given text-rules に、Feature の名前が `.feature の文の規則` の要件と、`性能` の要件がある
      When 利用者が、ドキュメントサイトの「開発者向け」にある text-rules のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「機能要件」の見出しの下に、`.feature の文の規則` の見出しと要件の表がある
      And 「非機能要件」の見出しの下に、`性能` の見出しと要件の表がある

    @component-integration
    Scenario: 非機能要件だけのページには、「機能要件」の見出しを表示しない
      Given pecot-visual の共通仕様のページに表示する要件が、Feature の名前が `性能` の要件だけになっている
      When 利用者が、ドキュメントサイトの pecot-visual の共通仕様のページを開く
        """
        sh -c "pnpm exec tsx libs/docs-site/src/cli.ts requirements --root $FIXTURE > $REQUIREMENTS && uv run --locked --project libs/docs-site/docs sphinx-build -W -b html $SOURCE $OUTPUT"
        """
      Then 「非機能要件」の見出しの下に、`性能` の見出しと要件の表がある
      And 「機能要件」の見出しは無い

  @req-site-004
  Rule: 利用者は、ドキュメントサイトから、要件ごとのテストの結果をテストレポートで確認できる

    @system-integration
    Scenario: 開発版のドキュメントサイトのフッターに、テストレポートへのリンクがある
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、製品の共通仕様のページを開く
        """
        reference/tools/pecot-tools-common.html
        """
      Then フッターに、`test-report/index.html` へのリンクがある

    @system-integration
    Scenario: URL の `tags` に要件の識別子を指定すると、その識別子のテストだけを表示する
      Given テストレポートに、tag が `@req-a-100` のテストと、tag が `@req-a-1000` のテストと、tag の無いテストがある
      When 利用者が、URL の `tags` に `@req-a-100` を指定して、テストレポートを開く
        """
        index.html?tags=%40req-a-100
        """
      Then 一覧に、tag が `@req-a-100` のテストだけを表示する

    @system-integration
    Scenario: ほかの識別子に前方一致する識別子を指定しても、その識別子のテストだけを表示する
      Given テストレポートに、tag が `@req-a-100` のテストと、tag が `@req-a-1000` のテストと、tag の無いテストがある
      When 利用者が、URL の `tags` に `@req-a-1000` を指定して、テストレポートを開く
        """
        index.html?tags=%40req-a-1000
        """
      Then 一覧に、tag が `@req-a-1000` のテストだけを表示する

    @system-integration
    Scenario: リリース版のフッターに、テストレポートに含まない製品の名前を表示する
      Given テストレポートに pecot-tools を含まないリリース版として作成したドキュメントサイトがある
      When 利用者が、トップページを開く
        """
        index.html
        """
      Then フッターのテストレポートへのリンクの後に、pecot-tools を含まないことを表示する

  @req-site-005
  Rule: 利用者は、ドキュメントサイトのどのページからも、ほかのページへ移動できる

    @system-integration
    Scenario: 幅 1440 px の画面で、どのページのヘッダーにも、「はじめに」「インストール」「ガイド」「リファレンス」へのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px の画面で、ドキュメントサイトのすべてのページを開く
        """
        **/*.html
        """
      Then どのページのヘッダーにも、「はじめに」「インストール」「ガイド」「リファレンス」のページへのリンクだけを、この順に表示する

    @system-integration
    Scenario: 幅 1440 px の画面で、どのページの左側のメニューにも、すべてのページへのリンクがある
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px の画面で、ドキュメントサイトのすべてのページを開く
        """
        **/*.html
        """
      Then どのページの左側のメニューにも、検索のページと索引のページを除く、すべてのページへのリンクがある

    @system-integration
    Scenario: 幅 390 px の画面で、メニューのボタンを押すと、すべてのページへのリンクがあるメニューを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 390 px の画面で、MCP のツール `issue_check` のページを開き、ヘッダーのメニューのボタンを押す
        """
        _generated/pecot-workflow/issue_check.html
        """
      Then 検索のページと索引のページを除く、すべてのページへのリンクがあるメニューを表示する
      And メニューに、同じリンクが 2 つ以上無い

  @req-site-006
  Rule: 利用者は、ドキュメントサイトの検索で、ツールの名前からそのツールのページを見つけられる

    @system-integration
    Scenario: ツールの名前で検索すると、検索の結果にそのツールのページを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、検索に `issue_check` と入力する
        """
        issue_check
        """
      Then 検索の結果に、MCP のツール `issue_check` のページへのリンクがある

  @req-site-007
  Rule: ドキュメントサイトは、開発版とプルリクエストのプレビューのページに、リリース版でないことと、リリース版へのリンクを表示する

    @system-integration
    Scenario: 開発版のページに、開発バージョンであることと、リリース版へのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、ドキュメントサイトのすべてのページを開く
        """
        **/*.html
        """
      Then どのページの先頭にも、「開発バージョンのドキュメントです」と、リリース版へのリンクがある

    @system-integration
    Scenario: プルリクエストのプレビューのページに、プレビューであることと、プルリクエストとリリース版へのリンクを表示する
      Given プルリクエスト #123 のプレビューとして作成したドキュメントサイトがある
      When 利用者が、トップページを開く
        """
        index.html
        """
      Then ページの先頭に、「プルリクエスト #123 のプレビューです」と、プルリクエスト #123 へのリンクと、リリース版へのリンクがある

    @system-integration
    Scenario: リリース版のページには、リリース版でないことの注意書きを表示しない
      Given リリース版として作成したドキュメントサイトがある
      When 利用者が、トップページを開く
        """
        index.html
        """
      Then ページの先頭に、注意書きとリリース版へのリンクが無い

  @req-site-008
  Rule: ドキュメントサイトは、本文を読みやすいように、ページを画面の幅に合わせて配置する

    @system-integration
    Scenario: 幅 390 px の画面で、すべてのページに水平スクロールが発生しない
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 390 px の画面で、ドキュメントサイトのすべてのページを開く
        """
        **/*.html
        """
      Then どのページでも、ページ全体に水平スクロールが発生しない

    @system-integration
    Scenario: 複数のレベルの見出しがあるページは、右側に目次を表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、MCP のツールのページと索引のページを開く
        """
        _generated/pecot-workflow/issue_check.html
        genindex.html
        """
      Then どちらの幅でも、どちらのページも、右側に目次を表示する

    @system-integration
    Scenario: 目次を表示しないページは、本文の右側に空白を表示しない
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、検索のページを除くすべてのページを開く
        """
        **/*.html
        !search.html
        """
      Then どちらの幅でも、目次を表示しないページの本文の右端が、外枠の右端と一致する

    @system-integration
    Scenario: ヘッダーのロゴとメニューを画面の幅全体に配置し、フッターの内容を中央に配置する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、トップページを開く
        """
        index.html
        """
      Then ヘッダーのロゴとメニューの左右の端が、画面の端から 32 px 以内にある
      And フッターの内容の左の余白と右の余白の差が、2 px 以内になる

    @system-integration
    Scenario: 幅 1440 px と 1920 px の画面で、段落とリストの幅が 50rem を超えない
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、幅 1440 px と 1920 px の画面で、ドキュメントサイトのすべてのページを開く
        """
        **/*.html
        """
      Then どちらの幅でも、本文の表の外にある段落とリストの幅が、50rem を超えるページが無い

  @req-site-009
  Rule: ドキュメントサイトの見出しのリンクは、読者が使用できるように、どの見出しでもアイコンで表示する

    @system-integration
    Scenario: どのページの見出しのリンクも、アイコンで表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、ドキュメントサイトのすべてのページを開く
        """
        **/*.html
        """
      Then 見出しのリンクにアイコンが無いページと、`¶` を表示するページが無い

    @system-integration
    Scenario: ページのタイトルでは、タイトルにカーソルを合わせるまで、見出しのリンクを表示しない
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、MCP のツールの一覧のページと MCP のツールのページを開く
        """
        reference/tools/pecot-workflow-tools.html
        _generated/pecot-workflow/issue_check.html
        """
      Then どちらのページも、タイトルのリンクのアイコンを表示しない

    @system-integration
    Scenario: ページのタイトルにカーソルを合わせると、見出しのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、MCP のツールの一覧のページと MCP のツールのページを開き、タイトルにカーソルを合わせる
        """
        reference/tools/pecot-workflow-tools.html
        _generated/pecot-workflow/issue_check.html
        """
      Then どちらのページも、タイトルのリンクのアイコンを表示する

  @req-site-010
  Rule: ドキュメントサイトは、リファレンスのページに、プラグインと pecot-actions のページへのリンクを表示する

    @system-integration
    Scenario: リファレンスのページの本文の一覧に、3 つのプラグインと pecot-actions のページへのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、リファレンスのページを開く
        """
        reference/index.html
        """
      Then 本文の一覧に、pecot-workflow・pecot-tools・pecot-visual・pecot-actions のページへのリンクがある
      And 本文の一覧に、「インタフェース定義」「ファイル形式」「開発ツール」へのリンクは無い

    @system-integration
    Scenario: リファレンスのページを開くと、pecot-coordinator のページへのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `plugins/pecot-coordinator/` に、スキルがある
      When 利用者が、リファレンスのページを開く
        """
        reference/index.html
        """
      Then 本文の一覧に、pecot-coordinator のページへのリンクが表示される

  @req-site-011
  Rule: ドキュメントサイトは、プラグインが提供するものを、種類ごとのページに表示する

    @system-integration
    Scenario: pecot-tools のページに、共通仕様・コネクタへのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、pecot-tools のページを開く
        """
        reference/tools/pecot-tools.html
        """
      Then 本文に、「共通仕様」「コネクタ」へのリンクがある
      And 本文に、「ツール一覧」へのリンクは無い

    @system-integration
    Scenario: pecot-workflow の「コネクタ」のページに、ツール・リソースへのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、pecot-workflow の「コネクタ」のページを開く
        """
        reference/tools/pecot-workflow-mcp.html
        """
      Then 本文に、「ツール」「リソース」へのリンクがある

    @system-integration
    Scenario: pecot-tools の「コネクタ」のページに、リソースへのリンクを表示しない
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、pecot-tools の「コネクタ」のページを開く
        """
        reference/tools/pecot-tools-mcp.html
        """
      Then 本文に、「ツール」へのリンクがある
      And 本文に、「リソース」へのリンクは無い

    @system-integration
    Scenario: pecot-visual のページに、共通仕様・コネクタ・ファイル形式へのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、pecot-visual のページを開く
        """
        reference/tools/pecot-visual.html
        """
      Then 本文に、「共通仕様」「コネクタ」「ファイル形式」へのリンクがある

    @system-integration
    Scenario: pecot-visual の「ファイル形式」のページに、EvidenceSpec のページへのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      When 利用者が、pecot-visual の「ファイル形式」のページを開く
        """
        reference/tools/pecot-visual-file-formats.html
        """
      Then 本文に、EvidenceSpec のページへのリンクがある

    @system-integration
    Scenario: pecot-workflow のページを開くと、「共通仕様」「スキル」「コネクタ」へのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `plugins/pecot-workflow/` に、スキルとコネクタがある
      When 利用者が、pecot-workflow のページを開く
        """
        reference/tools/pecot-workflow.html
        """
      Then 本文に、「共通仕様」「スキル」「コネクタ」へのリンクが、この順に表示される

    @system-integration
    Scenario: pecot-coordinator のページを開くと、「スキル」へのリンクだけを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `plugins/pecot-coordinator/` に、スキルだけがある
      When 利用者が、pecot-coordinator のページを開く
        """
        reference/tools/pecot-coordinator.html
        """
      Then 本文に、「スキル」へのリンクだけが表示される

    @system-integration
    Scenario: pecot-visual の「スキル」のページを開くと、`v-drawio`・`v-evidence`・`v-slidev` のページへのリンクを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `plugins/pecot-visual/skills/` に、`v-drawio`・`v-evidence`・`v-slidev` がある
      When 利用者が、pecot-visual の「スキル」のページを開く
        """
        reference/tools/pecot-visual-skills.html
        """
      Then 一覧に、`v-drawio`・`v-evidence`・`v-slidev` のページへのリンクが表示される

  @req-site-012
  Rule: ドキュメントサイトは、ツール・スキル・action・ワークフローのページの冒頭に、`.feature` の `Feature:` の下にある説明文を表示する

    @system-integration
    Scenario: ツール `issue_check` のページを開くと、`issue_check.feature` の `Feature:` の下にある説明文を表示する
      Given 開発版として作成したドキュメントサイトがある
      And `issue_check.feature` の `Feature:` の下に、次の説明文がある
        """
        Issue を作成する前に、内容の誤りを確認するツールです。w-ready などのスキルが、Issue を起票するときに使用します。
        """
      When 利用者が、MCP のツール `issue_check` のページを開く
        """
        _generated/pecot-workflow/issue_check.html
        """
      Then 題の直後の段落に、次の説明文が表示される
        """
        Issue を作成する前に、内容の誤りを確認するツールです。w-ready などのスキルが、Issue を起票するときに使用します。
        """

    @system-integration
    Scenario: action `board sync` のページを開くと、`board-sync.feature` の `Feature:` の下にある説明文を表示する
      Given 開発版として作成したドキュメントサイトがある
      And `board-sync.feature` の `Feature:` の下に、次の説明文がある
        """
        Issue と PR の状態を、ボードに反映する action です。Issue か PR の状態が変わったときに、pecot-board-sync.yml が使用します。
        """
      When 利用者が、action `board sync` のページを開く
        """
        _generated/pecot-actions/board-sync.html
        """
      Then 題の直後の段落に、次の説明文が表示される
        """
        Issue と PR の状態を、ボードに反映する action です。Issue か PR の状態が変わったときに、pecot-board-sync.yml が使用します。
        """

    @system-integration
    Scenario: ワークフロー `pecot-review` のページを開くと、`pecot-review.feature` の `Feature:` の下にある説明文を表示する
      Given 開発版として作成したドキュメントサイトがある
      And `pecot-review.feature` の `Feature:` の下に、次の説明文がある
        """
        PR をレビューし、指摘を PR に投稿するワークフローです。PR を開いたときに実行されます。
        """
      When 利用者が、ワークフロー `pecot-review` のページを開く
        """
        _generated/pecot-actions-workflows/pecot-review.html
        """
      Then 題の直後の段落に、次の説明文が表示される
        """
        PR をレビューし、指摘を PR に投稿するワークフローです。PR を開いたときに実行されます。
        """

    @system-integration
    Scenario: スキル `w-active` のページを開くと、`w-active.feature` の `Feature:` の下にある説明文を表示する
      Given 開発版として作成したドキュメントサイトがある
      And `w-active.feature` の `Feature:` の下に、次の説明文がある
        """
        Issue の計画を作成し、承認された計画を実装するスキルです。Ready の Issue の作業を始めるときに使用します。
        """
      When 利用者が、スキル `w-active` のページを開く
        """
        _generated/pecot-workflow-skills/w-active.html
        """
      Then 題の直後の段落に、次の説明文が表示される
        """
        Issue の計画を作成し、承認された計画を実装するスキルです。Ready の Issue の作業を始めるときに使用します。
        """

  @req-site-013
  Rule: ドキュメントサイトは、ツール・スキル・action・ワークフローの一覧に、それぞれの説明文の最初の文を表示する

    @system-integration
    Scenario: pecot-workflow のツールの一覧を開くと、`issue_check` の行に「Issue を作成する前に、内容の誤りを確認するツールです。」だけを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `issue_check.feature` の `Feature:` の下に、次の説明文がある
        """
        Issue を作成する前に、内容の誤りを確認するツールです。w-ready などのスキルが、Issue を起票するときに使用します。
        """
      When 利用者が、pecot-workflow の「ツール」のページを開く
        """
        reference/tools/pecot-workflow-tools.html
        """
      Then `issue_check` の行の「説明」に「Issue を作成する前に、内容の誤りを確認するツールです。」だけが表示される

    @system-integration
    Scenario: ワークフローの一覧を開くと、`pecot-review` の行に「PR をレビューし、指摘を PR に投稿するワークフローです。」だけを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `pecot-review.feature` の `Feature:` の下に、次の説明文がある
        """
        PR をレビューし、指摘を PR に投稿するワークフローです。PR を開いたときに実行されます。
        """
      When 利用者が、pecot-actions の「ワークフロー」のページを開く
        """
        reference/tools/pecot-actions-workflows.html
        """
      Then `pecot-review` の行の「説明」に「PR をレビューし、指摘を PR に投稿するワークフローです。」だけが表示される

    @system-integration
    Scenario: pecot-workflow のスキルの一覧を開くと、`w-active` の行に「Issue の計画を作成し、承認された計画を実装するスキルです。」だけを表示する
      Given 開発版として作成したドキュメントサイトがある
      And `w-active.feature` の `Feature:` の下に、次の説明文がある
        """
        Issue の計画を作成し、承認された計画を実装するスキルです。Ready の Issue の作業を始めるときに使用します。
        """
      When 利用者が、pecot-workflow の「スキル」のページを開く
        """
        reference/tools/pecot-workflow-skills.html
        """
      Then `w-active` の行の「説明」に「Issue の計画を作成し、承認された計画を実装するスキルです。」だけが表示される
