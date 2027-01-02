Feature: ドキュメントサイト

  @DOCS_SITE-SCREEN-DOCS_SITE-001
  Rule: 利用者は、ドキュメントサイトで、MCP のツール・action・pecot-actions のワークフローの使い方を、それぞれのページで確認できる

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-001-001
    Scenario: pecot-actions に 4 つのワークフローがあると、ワークフローごとのページを作成する
      Given pecot-actions に、ワークフロー `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` がある
      When 開発者が、ドキュメントサイトを作成する
      Then 題が `pecot-board-sync`・`pecot-github-ops`・`pecot-handoff`・`pecot-review` の 4 つのページが作成される
      And どのワークフローのページにも、`pecot-review.yml` のような、そのワークフローのファイル名が表示される
      And pecot-actions の「ワークフロー」のページに、4 つのページへのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-001-002
    Scenario: MCP のツール `issue_check` のページを開くと、使用例・引数・出力・エラーを、この順に表示する
      Given 開発版のドキュメントサイトがある
      And インタフェース定義書の `issue_check` の項目に、使用例・引数・出力・エラーがある
      When 利用者が、MCP のツール `issue_check` のページを開く
      Then 「使用例」「引数」「出力」「エラー」の見出しが、この順に表示される
      And 「引数」の見出しの下に、`issue_check` のすべての引数の名前が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-001-003
    Scenario: action `board sync` のページを開くと、使用例・入力・出力・エラーを、この順に表示する
      Given 開発版のドキュメントサイトがある
      And インタフェース定義書の `board sync` の項目に、使用例・入力・出力・エラーがある
      When 利用者が、action `board sync` のページを開く
      Then 「使用例」「入力」「出力」「エラー」の見出しが、この順に表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-001-004
    Scenario: MCP のツール `issue_check` のページを開くと、右側に、ツールの ID・製品の名前・インタフェースの種類を表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面で、MCP のツール `issue_check` のページを開く
      Then ページの右側に、「ID」「Group」「Interface」の 3 つの項目だけが表示される
      And ページの右側の「ID」に、`PW-MCP-ISSUE_CHECK` が表示される
      And ページの右側の「Group」に、`pecot-workflow` が表示される
      And ページの右側の「Interface」に、`MCP` が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-001-005
    Scenario: 製品ごとのツールの一覧のページを開くと、定義書にあるすべてのツールと action のページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、製品ごとのツールの一覧のページを開く
      Then どの一覧にも、その製品の定義書にあるすべてのツールと action へのリンクが表示される
      And どのリンクの先にも、ページがある

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-001-006
    Scenario: action `board sync` のページを開くと、右側の「ID」に、`board sync` の要件の識別子から番号を除いた `PA-ACTION-BOARD_SYNC` を表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面で、action `board sync` のページを開く
      Then ページの右側の「ID」に、`PA-ACTION-BOARD_SYNC` が表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-002
  Rule: ドキュメントサイトは、Feature の名前が製品・ツール・スキル・action・ワークフローの名前と同じ要件を、そのページの「機能要件」に表示する

    製品は、`targets.json` に名前のある project と、スキルのあるプラグインにする。
    ツールと action の名前は、各製品の `generated.json` の `name` にする。
    スキルの名前は、`plugins/*/skills/<名前>/SKILL.md` のディレクトリの名前にする。
    ワークフローの名前は、`packages/pecot-actions/workflows/<名前>.yml` のファイル名から `.yml` を除いた名前にする。

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-001
    Scenario: 名前が `aws_s3_ls` の Feature に要件 `REQ-001` があると、MCP のツール `aws_s3_ls` のページの「機能要件」に `REQ-001` を表示する
      Given 名前が `aws_s3_ls` の Feature に、要件 `REQ-001` がある
      And インタフェース定義書に、`aws_s3_ls` の振る舞いの項目がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、MCP のツール `aws_s3_ls` のページを開く
      Then 「機能要件」の表に、`REQ-001` と Rule の文が表示される
      And `REQ-001` が、その要件のテストの結果へのリンクになっている
      And 「機能要件」の表の列が、「ID」と「要件」だけになっている
      And 「機能要件」の表の前に、「ID のリンクから、テストの結果を確認できます。」が表示される
      And 「機能要件」の表に、定義書の振る舞いの項目が表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-002
    Scenario: 名前が `github ops` の Feature に要件 `REQ-001` があると、action `github ops` のページの「機能要件」に `REQ-001` を表示する
      Given 名前が `github ops` の Feature に、要件 `REQ-001` がある
      And インタフェース定義書に、`github ops` の振る舞いの項目がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、action `github ops` のページを開く
      Then 「機能要件」の表に、`REQ-001` と Rule の文が表示される
      And `REQ-001` が、その要件のテストの結果へのリンクになっている
      And 「機能要件」の表に、定義書の振る舞いの項目が表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-003
    Scenario: 名前が `pecot-tools` の Feature と `pecot-actions` の Feature に要件があると、それぞれの製品の共通仕様のページに要件を表示する
      Given 名前が `pecot-tools` の Feature に、要件 `REQ-001` がある
      And 名前が `pecot-actions` の Feature に、要件 `REQ-002` がある
      And インタフェース定義書に、pecot-tools の共通の振る舞いの項目がある
      When 開発者が、開発版のドキュメントサイトを作成する
      Then pecot-tools の共通仕様のページの「機能要件」の表に、`REQ-001` と Rule の文が表示される
      And pecot-actions の共通仕様のページの「機能要件」の表に、`REQ-002` と Rule の文が表示される
      And pecot-tools の共通仕様のページの「機能要件」の表に、定義書の振る舞いの項目が表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-004
    Scenario: `aws_s3_ls` と pecot-tools に要件が無いと、どちらのページにも「機能要件」を表示しない
      Given インタフェース定義書に、`aws_s3_ls` の振る舞いの項目がある
      And インタフェース定義書に、pecot-tools の共通の振る舞いの項目がある
      And 名前が `aws_s3_ls` の Feature に、識別子の無い Rule だけがある
      And 名前が `pecot-tools` の Feature が無い
      When 開発者が、ドキュメントサイトを作成する
      Then ドキュメントサイトの作成が成功する
      And MCP のツール `aws_s3_ls` のページに、「機能要件」が表示されない
      And pecot-tools の共通仕様のページに、「機能要件」が表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-005
    Scenario: 名前が `w-active` の Feature に要件 `REQ-001` と `REQ-002` があると、スキル `w-active` のページの「機能要件」に 2 件を表示する
      Given 名前が `w-active` の Feature に、要件 `REQ-001` がある
      And 名前が `w-active` の Feature に、要件 `REQ-002` がある
      And その要件を掲載したドキュメントサイトがある
      When 利用者が、スキル `w-active` のページを開く
      Then 「機能要件」の表に、`REQ-001` と `REQ-002` が表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-006
    Scenario: 名前が `pecot-review` の Feature に要件 `REQ-001` があると、ワークフロー `pecot-review` のページの「機能要件」に `REQ-001` を表示する
      Given pecot-actions に、ワークフロー `pecot-review` がある
      And 名前が `pecot-review` の Feature に、要件 `REQ-001` がある
      When 開発者が、ドキュメントサイトを作成する
      Then ワークフロー `pecot-review` のページの「機能要件」の表に、`REQ-001` と Rule の文が表示される
      And pecot-actions の共通仕様のページに、`pecot-review` の見出しが表示されない
      And pecot-actions の共通仕様のページに、`pecot-review` の要件が表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-002-007
    Scenario: プルリクエストのプレビューで MCP のツール `aws_s3_ls` のページを開くと、`REQ-001` をリンクの無い文字で表示する
      Given 名前が `aws_s3_ls` の Feature に、要件 `REQ-001` がある
      And その要件を掲載した、プルリクエストのプレビューのドキュメントサイトがある
      When 利用者が、MCP のツール `aws_s3_ls` のページを開く
      Then 「機能要件」の表に、`REQ-001` と Rule の文が表示される
      And `REQ-001` が、リンクの無い文字で表示される
      And 「テストの結果がありません」が表示されない
      And 「ID のリンクから、テストの結果を確認できます。」が表示されない

    @component @DOCS_SITE-SCREEN-DOCS_SITE-002-008
    Scenario: テストレポートに `REQ-001` の結果だけがあると、`REQ-002` に「テストの結果がありません」を表示する
      Given ページの「機能要件」の表に、`REQ-001` と `REQ-002` がある
      And テストレポートに、`REQ-001` の結果だけがある
      When 利用者が、そのページを開く
      Then `REQ-002` に、「テストの結果がありません」が表示される
      And `REQ-001` に、「テストの結果がありません」が表示されない

    @component @DOCS_SITE-SCREEN-DOCS_SITE-002-009
    Scenario: テストの結果の有無を取得できないと、どの要件にもリンクだけを表示する
      Given ページの「機能要件」の表に、`REQ-001` と `REQ-002` がある
      And テストレポートから、テストの結果の有無を取得できない
      When 利用者が、そのページを開く
      Then どの要件にも、テストの結果へのリンクが表示される
      And どの要件にも、「テストの結果がありません」が表示されない

  @DOCS_SITE-SCREEN-DOCS_SITE-003
  Rule: ドキュメントサイトは、名前がどのページの名前とも異なる Feature の要件を、`.feature` を配置した project のページの、Feature の名前の見出しの下に表示する

    `.feature` を配置した project は、`.feature` のパスに最も近い `project.json` で決める。
    project のページは、製品では共通仕様のページ、製品でない project では「開発者向け」にある project ごとのページにする。

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-001
    Scenario: pecot-tools に名前が `例外処理` の Feature があると、pecot-tools の共通仕様のページに、`例外処理` の見出しと要件を表示する
      Given pecot-tools に、名前が `例外処理` の Feature がある
      And 名前が `例外処理` の Feature に、要件 `REQ-001` がある
      When 開発者が、ドキュメントサイトを作成する
      Then ドキュメントサイトの作成が成功する
      And pecot-tools の共通仕様のページの「機能要件」に、`例外処理` の見出しだけが表示される
      And pecot-tools の共通仕様のページの `例外処理` の見出しの下の表に、`REQ-001` と Rule の文が表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-002
    Scenario: pecot-tools に名前が `例外処理` と `接続方式` の Feature があると、Feature ごとに見出しと表を表示する
      Given pecot-tools に、名前が `例外処理` の Feature がある
      And pecot-tools に、名前が `接続方式` の Feature がある
      And 名前が `例外処理` の Feature に、要件 `REQ-001` がある
      And 名前が `接続方式` の Feature に、要件 `REQ-001` がある
      When 開発者が、ドキュメントサイトを作成する
      Then pecot-tools の共通仕様のページの「機能要件」に、`例外処理` と `接続方式` の見出しだけが表示される
      And どちらの見出しの下の表にも、その Feature の要件だけが表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-003
    Scenario: pecot-coordinator に名前が `機能` の Feature があると、pecot-coordinator の共通仕様のページに要件を表示する
      Given pecot-coordinator に、名前が `機能` の Feature がある
      And 名前が `機能` の Feature に、要件 `REQ-001` がある
      When 開発者が、ドキュメントサイトを作成する
      Then pecot-coordinator の共通仕様のページの `機能` の見出しの下の表に、`REQ-001` と Rule の文が表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-004
    Scenario: text-rules に要件 `REQ-001` があると、「開発者向け」にある text-rules のページに `REQ-001` を表示する
      Given text-rules に、名前が `.feature の文の規則` の Feature がある
      And 名前が `.feature の文の規則` の Feature に、要件 `REQ-001` がある
      And workflow-core に、Feature が無い
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、「開発者向け」のページを開く
      Then 本文の一覧に、text-rules のページへのリンクだけが表示される
      And 本文の一覧に、workflow-core のページへのリンクが表示されない
      And 「開発者向け」にある text-rules のページの「機能要件」に、`.feature の文の規則` の見出しだけが表示される
      And 「開発者向け」にある text-rules のページの `.feature の文の規則` の見出しの下の表に、`REQ-001` と Rule の文が表示される
      And 「開発者向け」にある text-rules のページの `REQ-001` が、その要件のテストの結果へのリンクになっている

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-005
    Scenario: text-rules に要件があるサイトでリファレンスのページを開くと、text-rules のページへのリンクを表示しない
      Given text-rules に、名前が `.feature の文の規則` の Feature がある
      And 名前が `.feature の文の規則` の Feature に、要件 `REQ-001` がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、リファレンスのページを開く
      Then 本文の一覧に、pecot-tools のページへのリンクが表示される
      And 本文の一覧に、text-rules のページへのリンクが表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-006
    Scenario: githooks に要件 `REQ-001` があると、「開発者向け」にある githooks のページに `REQ-001` を表示する
      Given githooks に、名前が `hook の規則` の Feature がある
      And 名前が `hook の規則` の Feature に、要件 `REQ-001` がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、「開発者向け」のページを開く
      Then 本文の一覧に、githooks のページへのリンクだけが表示される
      And 「開発者向け」にある githooks のページの「機能要件」の表に、`REQ-001` と Rule の文が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-003-007
    Scenario: 開発版のドキュメントサイトで「開発者向け」のページを開くと、docs-site と living-docs のページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、「開発者向け」のページを開く
      Then 本文の一覧に、docs-site のページへのリンクが表示される
      And 本文の一覧に、living-docs のページへのリンクが表示される
      And 本文の一覧に、interface-spec のページへのリンクが表示されない

  @DOCS_SITE-SCREEN-DOCS_SITE-004
  Rule: ドキュメントサイトは、要件の ID に、`.feature` の要件の識別子を省略せずに表示する

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-004-001
    Scenario: 要件 `GITHOOKS-HOOK-COMMIT-001` があると、githooks のページに `GITHOOKS-HOOK-COMMIT-001` を表示する
      Given `githooks-hook-commit.feature` に、要件 `GITHOOKS-HOOK-COMMIT-001` がある
      When 利用者が、githooks のページを開く
      Then 「機能要件」の表の ID に、`GITHOOKS-HOOK-COMMIT-001` が表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-004-002
    Scenario: `issue_check` に要件 `PW-MCP-ISSUE_CHECK-001` があると、`issue_check` のページに `PW-MCP-ISSUE_CHECK-001` を表示する
      Given `pw-mcp-issue-check.feature` に、要件 `PW-MCP-ISSUE_CHECK-001` がある
      When 利用者が、`issue_check` のページを開く
      Then 「機能要件」の表の ID に、`PW-MCP-ISSUE_CHECK-001` が表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-005
  Rule: ドキュメントサイトは、スキルのページで、eval のある要件の ID だけに、テストレポートへのリンクを付ける

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-005-001
    Scenario: `REQ-001` だけに eval があると、`REQ-001` だけをテストの結果へのリンクにする
      Given 名前が `w-active` の Feature に、eval のある要件 `REQ-001` がある
      And 名前が `w-active` の Feature に、eval の無い要件 `REQ-002` がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、スキル `w-active` のページを開く
      Then `REQ-001` が、その要件のテストの結果へのリンクになっている
      And `REQ-002` が、リンクの無い文字で表示される
      And 「機能要件」の表の前に、「ID のリンクから、eval の結果を確認できます。リンクの無い要件に、eval はありません。」が表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-005-002
    Scenario: プルリクエストのプレビューでスキル `w-active` のページを開くと、eval のある `REQ-001` をリンクの無い文字で表示する
      Given 名前が `w-active` の Feature に、eval のある要件 `REQ-001` がある
      And その要件を掲載した、プルリクエストのプレビューのドキュメントサイトがある
      And プルリクエストのプレビューに、テストレポートが無い
      When 利用者が、スキル `w-active` のページを開く
      Then `REQ-001` が、リンクの無い文字で表示される
      And 「機能要件」の表の前に、ID のリンクの説明が表示されない

  @DOCS_SITE-SCREEN-DOCS_SITE-006
  Rule: ドキュメントサイトは、もしスキルのすべての要件に eval が無いなら、そのスキルのページに、eval が存在しないことを表示する

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-006-001
    Scenario: `w-breakdown` のすべての要件に eval が無いと、スキル `w-breakdown` のページに「このスキルに eval はありません。」を表示する
      Given 名前が `w-breakdown` の Feature に、eval の無い要件 `REQ-001` がある
      And 名前が `w-breakdown` の Feature に、eval の無い要件 `REQ-002` がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、スキル `w-breakdown` のページを開く
      Then 「機能要件」の表の前に、「このスキルに eval はありません。」が表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-007
  Rule: ドキュメントサイトは、非機能要件を、「機能要件」とは別の「非機能要件」の見出しの下に表示する

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-007-001
    Scenario: pecot-tools に名前が `外部インタフェース` と `信頼性` の Feature があると、`信頼性` の要件だけを「非機能要件」の下に表示する
      Given pecot-tools に、名前が `外部インタフェース` の Feature がある
      And pecot-tools に、名前が `信頼性` の Feature がある
      And 名前が `外部インタフェース` の Feature に、要件 `REQ-001` がある
      And 名前が `信頼性` の Feature に、要件 `REQ-001` がある
      And その要件を掲載したドキュメントサイトがある
      When 利用者が、pecot-tools の共通仕様のページを開く
      Then 「機能要件」の見出しの下に、`外部インタフェース` の要件の表が表示される
      And 「非機能要件」の見出しの下に、`信頼性` の要件の表だけが表示される
      And 「機能要件」の見出しの下に、`信頼性` の見出しが表示されない

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-007-002
    Scenario: text-rules に名前が `性能` の Feature があると、「開発者向け」にある text-rules のページの「非機能要件」に `性能` の要件を表示する
      Given text-rules に、名前が `.feature の文の規則` の Feature がある
      And text-rules に、名前が `性能` の Feature がある
      And 名前が `.feature の文の規則` の Feature に、要件 `REQ-001` がある
      And 名前が `性能` の Feature に、要件 `REQ-001` がある
      And その要件を掲載したドキュメントサイトがある
      When 利用者が、「開発者向け」にある text-rules のページを開く
      Then 「機能要件」の見出しの下に、`.feature の文の規則` の要件の表が表示される
      And 「非機能要件」の見出しの下に、`性能` の要件の表だけが表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-007-003
    Scenario: pecot-visual に名前が `性能` の Feature だけがあると、pecot-visual の共通仕様のページに「機能要件」の見出しを表示しない
      Given pecot-visual に、名前が `性能` の Feature だけがある
      And 名前が `性能` の Feature に、要件 `REQ-001` がある
      And その要件を掲載したドキュメントサイトがある
      When 利用者が、pecot-visual の共通仕様のページを開く
      Then 「非機能要件」の見出しの下に、`性能` の要件の表だけが表示される
      And 「機能要件」の見出しが表示されない

  @DOCS_SITE-SCREEN-DOCS_SITE-008
  Rule: 利用者は、ドキュメントサイトから、要件ごとのテストの結果をテストレポートで確認できる

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-008-001
    Scenario: 開発版のドキュメントサイトで pecot-tools の共通仕様のページを開くと、フッターにテストレポートへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-tools の共通仕様のページを開く
      Then フッターに、テストレポートへのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-008-002
    Scenario: 要件 `REQ-100` のテストの結果を開くと、`REQ-100` のテストだけを表示する
      Given テストレポートに、要件 `REQ-100` のテストがある
      And テストレポートに、要件 `REQ-1000` のテストがある
      And テストレポートに、どの要件のテストでもないテストがある
      When 利用者が、要件 `REQ-100` のテストの結果を開く
      Then テストの一覧に、要件 `REQ-100` のテストだけが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-008-003
    Scenario: 番号が `REQ-100` で始まる要件 `REQ-1000` のテストの結果を開くと、`REQ-1000` のテストだけを表示する
      Given テストレポートに、要件 `REQ-100` のテストがある
      And テストレポートに、要件 `REQ-1000` のテストがある
      And テストレポートに、どの要件のテストでもないテストがある
      When 利用者が、要件 `REQ-1000` のテストの結果を開く
      Then テストの一覧に、要件 `REQ-1000` のテストだけが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-008-004
    Scenario: テストレポートに pecot-tools の結果が無いリリース版のトップページを開くと、フッターに「pecot-tools は含みません」を表示する
      Given リリース版のテストレポートに、pecot-tools の結果が無い
      And リリース版のドキュメントサイトがある
      When 利用者が、トップページを開く
      Then フッターのテストレポートへのリンクの後に、「pecot-tools は含みません」が表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-009
  Rule: 利用者は、ドキュメントサイトのどのページからも、ほかのページへ移動できる

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-009-001
    Scenario: パソコンの幅の画面ですべてのページを開くと、どのページのヘッダーにも、「はじめに」「インストール」「ガイド」「リファレンス」へのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面で、ドキュメントサイトのすべてのページを開く
      Then どのページのヘッダーにも、「はじめに」「インストール」「ガイド」「リファレンス」へのリンクだけが、この順に表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-009-002
    Scenario: パソコンの幅の画面ですべてのページを開くと、どのページの左側のメニューにも、すべてのページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面で、ドキュメントサイトのすべてのページを開く
      Then どのページの左側のメニューにも、検索と索引のページを除く、すべてのページへのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-009-003
    Scenario: スマートフォンの幅の画面でヘッダーのメニューのボタンを押すと、すべてのページへのリンクがあるメニューを表示する
      Given 開発版のドキュメントサイトがある
      And 利用者が、スマートフォンの幅の画面で、MCP のツール `issue_check` のページを開いた
      When 利用者が、ヘッダーのメニューのボタンを押す
      Then メニューに、検索と索引のページを除く、すべてのページへのリンクが表示される
      And メニューに、同じリンクが 2 つ以上表示されない

  @DOCS_SITE-SCREEN-DOCS_SITE-010
  Rule: 利用者は、ドキュメントサイトの検索で、ツールの名前からそのツールのページを見つけられる

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-010-001
    Scenario: `issue_check` を検索すると、検索の結果に MCP のツール `issue_check` のページを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、ドキュメントサイトで `issue_check` を検索する
      Then 検索の結果に、MCP のツール `issue_check` のページへのリンクが表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-011
  Rule: ドキュメントサイトは、開発版とプルリクエストのプレビューのページに、リリース版でないことと、リリース版へのリンクを表示する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-011-001
    Scenario: 開発版のすべてのページを開くと、どのページの先頭にも、「開発バージョンのドキュメントです」とリリース版へのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、ドキュメントサイトのすべてのページを開く
      Then どのページの先頭にも、「開発バージョンのドキュメントです」が表示される
      And どのページの先頭にも、リリース版へのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-011-002
    Scenario: プルリクエスト #123 のプレビューのトップページを開くと、「プルリクエスト #123 のプレビューです」と、プルリクエストとリリース版へのリンクを表示する
      Given プルリクエスト #123 のプレビューのドキュメントサイトがある
      When 利用者が、トップページを開く
      Then ページの先頭に、「プルリクエスト #123 のプレビューです」が表示される
      And ページの先頭に、プルリクエスト #123 へのリンクが表示される
      And ページの先頭に、リリース版へのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-011-003
    Scenario: リリース版のトップページを開くと、リリース版でないことの注意書きを表示しない
      Given リリース版のドキュメントサイトがある
      When 利用者が、トップページを開く
      Then ページの先頭に、リリース版でないことの注意書きが表示されない
      And ページの先頭に、リリース版へのリンクが表示されない

  @DOCS_SITE-SCREEN-DOCS_SITE-012
  Rule: ドキュメントサイトは、本文を読みやすいように、ページを画面の幅に合わせて配置する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-012-001
    Scenario: スマートフォンの幅の画面ですべてのページを開くと、どのページにも水平スクロールが発生しない
      Given 開発版のドキュメントサイトがある
      When 利用者が、スマートフォンの幅の画面で、ドキュメントサイトのすべてのページを開く
      Then どのページでも、ページ全体の水平スクロールが発生しない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-012-002
    Scenario: 複数のレベルの見出しがあるページを開くと、右側に目次を表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面と、さらに広い画面で、MCP のツール `issue_check` のページと索引のページを開く
      Then どちらの画面でも、どちらのページの右側にも、目次が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-012-003
    Scenario: 目次を表示しないページを開くと、本文の右側に余分な空白を表示しない
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面と、さらに広い画面で、検索のページを除くすべてのページを開く
      Then どちらの画面でも、目次を表示しないページの本文の右側に、余分な空白が表示されない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-012-004
    Scenario: トップページを開くと、ヘッダーの内容を画面の左端から右端まで配置し、フッターの内容を画面の中央に配置する
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面と、さらに広い画面で、トップページを開く
      Then ヘッダーの内容が、画面の左端から右端まで配置される
      And フッターの内容が、画面の中央に配置される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-012-005
    Scenario: パソコンの幅の画面と、さらに広い画面ですべてのページを開くと、段落とリストの幅が、本文の幅の上限を超えない
      Given 開発版のドキュメントサイトがある
      When 利用者が、パソコンの幅の画面と、さらに広い画面で、ドキュメントサイトのすべてのページを開く
      Then どちらの画面でも、表の外にある段落とリストの幅が、本文の幅の上限を超えない

  @DOCS_SITE-SCREEN-DOCS_SITE-013
  Rule: ドキュメントサイトの見出しのリンクは、読者が使用できるように、どの見出しでもアイコンで表示する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-013-001
    Scenario: すべてのページを開くと、どのページの見出しのリンクも、アイコンで表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、ドキュメントサイトのすべてのページを開く
      Then どのページの見出しのリンクにも、アイコンが表示される
      And どのページの見出しのリンクにも、記号の文字が表示されない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-013-002
    Scenario: ページのタイトルにカーソルを合わせていないと、タイトルのリンクのアイコンを表示しない
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-workflow の「ツール」のページと MCP のツール `issue_check` のページを開く
      Then どちらのページにも、タイトルのリンクのアイコンが表示されない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-013-003
    Scenario: ページのタイトルにカーソルを合わせると、タイトルのリンクのアイコンを表示する
      Given 開発版のドキュメントサイトがある
      And 利用者が、pecot-workflow の「ツール」のページと MCP のツール `issue_check` のページを開いた
      When 利用者が、それぞれのページのタイトルにカーソルを合わせる
      Then どちらのページにも、タイトルのリンクのアイコンが表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-014
  Rule: ドキュメントサイトは、リファレンスのページに、プラグインと pecot-actions のページへのリンクを表示する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-014-001
    Scenario: リファレンスのページを開くと、3 つのプラグインと pecot-actions のページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、リファレンスのページを開く
      Then 本文の一覧に、pecot-workflow のページへのリンクが表示される
      And 本文の一覧に、pecot-tools のページへのリンクが表示される
      And 本文の一覧に、pecot-visual のページへのリンクが表示される
      And 本文の一覧に、pecot-actions のページへのリンクが表示される
      And 本文に、「インタフェース定義」「ファイル形式」「開発ツール」へのリンクが表示されない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-014-002
    Scenario: スキルのあるプラグイン pecot-coordinator があると、リファレンスのページに、pecot-coordinator のページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      And pecot-coordinator に、スキルがある
      When 利用者が、リファレンスのページを開く
      Then 本文の一覧に、pecot-coordinator のページへのリンクが表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-015
  Rule: ドキュメントサイトは、プラグインが提供するものを、種類ごとのページに表示する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-001
    Scenario: pecot-tools のページを開くと、「共通仕様」「コネクタ」へのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-tools のページを開く
      Then 本文に、「共通仕様」「コネクタ」へのリンクが表示される
      And 本文に、「ツール一覧」へのリンクが表示されない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-002
    Scenario: pecot-workflow の「コネクタ」のページを開くと、「ツール」「リソース」へのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-workflow の「コネクタ」のページを開く
      Then 本文に、「ツール」「リソース」へのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-003
    Scenario: pecot-tools の「コネクタ」のページを開くと、「リソース」へのリンクを表示しない
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-tools の「コネクタ」のページを開く
      Then 本文に、「ツール」へのリンクが表示される
      And 本文に、「リソース」へのリンクが表示されない

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-004
    Scenario: pecot-visual のページを開くと、「共通仕様」「コネクタ」「ファイル形式」へのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-visual のページを開く
      Then 本文に、「共通仕様」「コネクタ」「ファイル形式」へのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-005
    Scenario: pecot-visual の「ファイル形式」のページを開くと、EvidenceSpec のページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      When 利用者が、pecot-visual の「ファイル形式」のページを開く
      Then 本文に、EvidenceSpec のページへのリンクが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-006
    Scenario: pecot-workflow のページを開くと、「共通仕様」「スキル」「コネクタ」へのリンクを表示する
      Given 開発版のドキュメントサイトがある
      And pecot-workflow に、スキルがある
      And pecot-workflow に、コネクタがある
      When 利用者が、pecot-workflow のページを開く
      Then 本文に、「共通仕様」「スキル」「コネクタ」へのリンクだけが、この順に表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-007
    Scenario: pecot-coordinator のページを開くと、「共通仕様」「スキル」へのリンクだけを表示する
      Given 開発版のドキュメントサイトがある
      And pecot-coordinator に、スキルがある
      And pecot-coordinator に、コネクタが無い
      When 利用者が、pecot-coordinator のページを開く
      Then 本文に、「共通仕様」「スキル」へのリンクだけが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-015-008
    Scenario: pecot-visual の「スキル」のページを開くと、`v-drawio`・`v-evidence`・`v-slidev` のページへのリンクを表示する
      Given 開発版のドキュメントサイトがある
      And pecot-visual に、スキル `v-drawio`・`v-evidence`・`v-slidev` がある
      When 利用者が、pecot-visual の「スキル」のページを開く
      Then 一覧に、`v-drawio`・`v-evidence`・`v-slidev` のページへのリンクが表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-016
  Rule: ドキュメントサイトは、ツール・スキル・action・ワークフローのページの冒頭に、`.feature` の `Feature:` の下にある説明文を表示する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-016-001
    Scenario: MCP のツール `issue_check` のページを開くと、題の直後に、`issue_check` の説明文を表示する
      Given 開発版のドキュメントサイトがある
      And `issue_check` の説明文の最初に、「Issue を作成する前に、内容の誤りと作業の進め方を確認するツールです。」の文がある
      And `issue_check` の説明文の 2 番目に、「w-ready などのスキルが、Issue を起票するときに使用します。」の文がある
      When 利用者が、MCP のツール `issue_check` のページを開く
      Then 題の直後に、説明文の 2 つの文が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-016-002
    Scenario: action `board sync` のページを開くと、題の直後に、`board sync` の説明文を表示する
      Given 開発版のドキュメントサイトがある
      And `board sync` の説明文の最初に、「Issue と PR の状態を、ボードに反映する action です。」の文がある
      And `board sync` の説明文の 2 番目に、「Issue か PR の状態が変わったときに、pecot-board-sync.yml が使用します。」の文がある
      When 利用者が、action `board sync` のページを開く
      Then 題の直後に、説明文の 2 つの文が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-016-003
    Scenario: ワークフロー `pecot-review` のページを開くと、題の直後に、`pecot-review` の説明文を表示する
      Given 開発版のドキュメントサイトがある
      And `pecot-review` の説明文の最初に、「PR をレビューし、指摘を PR に投稿するワークフローです。」の文がある
      And `pecot-review` の説明文の 2 番目に、「PR を開いたときに実行されます。」の文がある
      When 利用者が、ワークフロー `pecot-review` のページを開く
      Then 題の直後に、説明文の 2 つの文が表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-016-004
    Scenario: スキル `w-active` のページを開くと、題の直後に、`w-active` の説明文を表示する
      Given 開発版のドキュメントサイトがある
      And `w-active` の説明文の最初に、「Issue の計画を作成し、承認された計画を実装するスキルです。」の文がある
      And `w-active` の説明文の 2 番目に、「Ready の Issue の作業を始めるときに使用します。」の文がある
      When 利用者が、スキル `w-active` のページを開く
      Then 題の直後に、説明文の 2 つの文が表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-017
  Rule: ドキュメントサイトは、ツール・スキル・action・ワークフローの一覧に、それぞれの説明文の最初の文を表示する

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-017-001
    Scenario: pecot-workflow のツールの一覧を開くと、`issue_check` の行に「Issue を作成する前に、内容の誤りと作業の進め方を確認するツールです。」だけを表示する
      Given 開発版のドキュメントサイトがある
      And `issue_check` の説明文の最初に、「Issue を作成する前に、内容の誤りと作業の進め方を確認するツールです。」の文がある
      And `issue_check` の説明文の 2 番目に、「w-ready などのスキルが、Issue を起票するときに使用します。」の文がある
      When 利用者が、pecot-workflow の「ツール」のページを開く
      Then `issue_check` の行の「説明」に、「Issue を作成する前に、内容の誤りと作業の進め方を確認するツールです。」だけが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-017-002
    Scenario: ワークフローの一覧を開くと、`pecot-review` の行に「PR をレビューし、指摘を PR に投稿するワークフローです。」だけを表示する
      Given 開発版のドキュメントサイトがある
      And `pecot-review` の説明文の最初に、「PR をレビューし、指摘を PR に投稿するワークフローです。」の文がある
      And `pecot-review` の説明文の 2 番目に、「PR を開いたときに実行されます。」の文がある
      When 利用者が、pecot-actions の「ワークフロー」のページを開く
      Then `pecot-review` の行の「説明」に、「PR をレビューし、指摘を PR に投稿するワークフローです。」だけが表示される

    @system-integration @DOCS_SITE-SCREEN-DOCS_SITE-017-003
    Scenario: pecot-workflow のスキルの一覧を開くと、`w-active` の行に「Issue の計画を作成し、承認された計画を実装するスキルです。」だけを表示する
      Given 開発版のドキュメントサイトがある
      And `w-active` の説明文の最初に、「Issue の計画を作成し、承認された計画を実装するスキルです。」の文がある
      And `w-active` の説明文の 2 番目に、「Ready の Issue の作業を始めるときに使用します。」の文がある
      When 利用者が、pecot-workflow の「スキル」のページを開く
      Then `w-active` の行の「説明」に、「Issue の計画を作成し、承認された計画を実装するスキルです。」だけが表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-018
  Rule: ドキュメントサイトは、「開発者向け」のページに、開発ツール・開発スキル・ライブラリのうち、要件があるものだけを分けて表示する

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-018-001
    Scenario: githooks・release スキル・text-rules に要件があると、「開発ツール」「開発スキル」「ライブラリ」を分けて表示する
      Given `githooks-hook-commit.feature` に、要件 `GITHOOKS-HOOK-COMMIT-001` がある
      And `dev-skills-skill-release.feature` に、要件 `DEV_SKILLS-SKILL-RELEASE-001` がある
      And text-rules に、名前が `.feature の文の規則` の Feature がある
      And 名前が `.feature の文の規則` の Feature に、要件 `REQ-001` がある
      And その要件を掲載した、開発版のドキュメントサイトがある
      When 利用者が、「開発者向け」のページを開く
      Then 本文の一覧の 1 番目の階層に、「開発ツール」「開発スキル」「ライブラリ」だけがこの順に表示される
      And 本文の一覧の「開発ツール」の下に、githooks のページへのリンクだけが表示される
      And 本文の一覧の「ライブラリ」の下に、text-rules のページへのリンクだけが表示される

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-018-002
    Scenario: どのライブラリにも要件が無いと、「開発者向け」のページに「開発ツール」と「開発スキル」だけを表示する
      Given githooks と release スキルに、要件が 1 件ずつある
      And どのライブラリにも、要件が無い
      When 利用者が、「開発者向け」のページを開く
      Then 本文の一覧の 1 番目の階層に、「開発ツール」と「開発スキル」だけがこの順に表示される

  @DOCS_SITE-SCREEN-DOCS_SITE-019
  Rule: ドキュメントサイトは、ライブラリの機能の関数名と説明文を、機能の名前の見出しの下に表示する

    @component-integration @DOCS_SITE-SCREEN-DOCS_SITE-019-001
    Scenario: text-rules に説明文のある `Lint Japanese text` の Feature があると、見出しの下に関数名と説明文を表示する
      Given text-rules に、名前が `Lint Japanese text` の Feature がある
      And 名前が `Lint Japanese text` の Feature の説明文に、関数名 `lintText()` と「日本語の文を検査する関数です。」の段落がある
      And 名前が `Lint Japanese text` の Feature に、要件 `REQ-001` がある
      When 開発者が、ドキュメントサイトを作成する
      Then ドキュメントサイトの作成が成功する
      And 「開発者向け」にある text-rules のページの `Lint Japanese text` の見出しと表の間に、関数名 `lintText()` と「日本語の文を検査する関数です。」がこの順に表示される
