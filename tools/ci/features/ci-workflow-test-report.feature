Feature: テストレポート

  @CI-WORKFLOW-TEST_REPORT-001
  Rule: テストレポートは、要件ごとの結果の数を `test-report/requirements.json` に記載する

    @component-integration @CI-WORKFLOW-TEST_REPORT-001-001
    Scenario: 結果のある要件と結果の無い要件があると、結果のある要件の件数だけを記載する
      Given 要件 `req-a-001` のテストの結果が、2 件ある
      And 要件の識別子ではないタグのテストの結果が、1 件ある
      And 要件 `req-a-002` のテストの結果が無い
      When 開発者が、テストレポートを作成する
      Then `requirements.json` の `req-a-001` の件数が、2 件になる
      And `requirements.json` に、ほかの要件の件数が無い

    @component-integration @CI-WORKFLOW-TEST_REPORT-001-002
    Scenario: @eval のシナリオに実行の記録があると、記録の結果を要件の件数に含める
      Given 要件 `req-sample-001` の @eval のシナリオに、実行の記録がある
      When 開発者が、@eval のシナリオの記録を含むテストレポートを作成する
      Then 実行の記録の結果が、要件 `req-sample-001` の結果として記録される
      And `requirements.json` の `req-sample-001` の件数が、1 件になる

  @CI-WORKFLOW-TEST_REPORT-002
  Rule: テストレポートは、テスト環境につなぐ target の Scenario ごとに、その Scenario を最後に実行した結果を表示する

    @component @CI-WORKFLOW-TEST_REPORT-002-001
    Scenario: CI が一部のシナリオだけを実行すると、実行しなかったシナリオの前の結果も表示する
      Given マージされた PR の CI が、`test-features-github` のシナリオを 1 つだけ実行した
      When GitHub が、テストレポートに表示する結果の取得を開始する
      Then 実行したシナリオの結果が、その CI の結果になる
      And 実行しなかったシナリオの結果が、前の結果のまま残る

    @component @CI-WORKFLOW-TEST_REPORT-002-002
    Scenario: マージされた PR がシナリオを削除すると、削除したシナリオの結果を表示しない
      Given マージされた PR が、`test-features-github` のシナリオを 1 つ削除している
      When GitHub が、テストレポートに表示する結果の取得を開始する
      Then 削除したシナリオの結果が、テストレポートに表示する結果から除外される

  @CI-WORKFLOW-TEST_REPORT-003
  Rule: テストレポートを作成する run は、結果の無い Scenario を、テスト環境につなぐ target でも実行する

    @component @CI-WORKFLOW-TEST_REPORT-003-001
    Scenario: テスト環境に接続するテストスイートの結果が無いと、開発版のテストレポートの作成のときに実行する
      Given `test-features-github` に、前の開発版のテストレポートの結果が無い
      When GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する
      Then 実行するテストスイートが、`test-features-github` だけになる

    @component @CI-WORKFLOW-TEST_REPORT-003-002
    Scenario: リリースの対象に、テスト環境に接続するテストスイートがあると、リリース版のテストレポートの作成のときに実行する
      Given リリース版のテストレポートの対象に、`test-features-github` がある
      When GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する
      Then 実行するテストスイートに、`test-features-github` が含まれる

  @CI-WORKFLOW-TEST_REPORT-004
  Rule: テストレポートは、テストの結果を ISTQB のテストレベルで集計する

    @component-integration @CI-WORKFLOW-TEST_REPORT-004-001
    Scenario: テストのファイルのテストレベルが system に設定されていると、テストの結果のテストレベルを system にする
      Given テストのファイルのテストレベルが、system に設定されている
      When 開発者が、そのファイルのテストの結果を記録する
      Then テストの結果のテストレベルが、system になる

  @CI-WORKFLOW-TEST_REPORT-005
  Rule: テストレポートのテストピラミッドは、テストの独立性が高い順に下からテストレベルを並べる

    @component-integration @CI-WORKFLOW-TEST_REPORT-005-001
    Scenario: 4 つのテストレベルのテストの結果があると、テストピラミッドを独立性が高い順に下から表示する
      Given 4 つのテストレベルのテストの結果が、1 件ずつある
      When 開発者が、テストレポートのグラフを作成する
      Then テストピラミッドに、下から component・component-integration・system・system-integration の順にテストレベルが表示される
      And テストピラミッドのほかのグラフが表示される

  @CI-WORKFLOW-TEST_REPORT-006
  Rule: テストレポートは、シナリオの結果に、要件・シナリオ・機能の識別子をタグで表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-006-001
    Scenario: `issue_check.feature` に `@scenario-issue_check-001` のシナリオの結果があると、シナリオと機能の識別子のタグを表示する
      Given `issue_check.feature` に、`@scenario-issue_check-001` のシナリオの結果がある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果に、タグ `@scenario-issue_check-001` が表示される
      And シナリオの結果に、タグ `@feature-issue_check` が表示される

    @component-integration @CI-WORKFLOW-TEST_REPORT-006-002
    Scenario: 要件 `CI-WORKFLOW-RELEASE-001` の 1 つ目のシナリオの結果があると、要件・シナリオ・機能の識別子のタグを表示する
      Given `ci-workflow-release.feature` の要件 `CI-WORKFLOW-RELEASE-001` に、1 つ目のシナリオの結果がある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果に、タグ `@CI-WORKFLOW-RELEASE-001` が表示される
      And シナリオの結果に、タグ `@CI-WORKFLOW-RELEASE-001-001` が表示される
      And シナリオの結果に、タグ `@CI-WORKFLOW-RELEASE` が表示される

  @CI-WORKFLOW-TEST_REPORT-007
  Rule: リリース版のテストレポートは、シナリオの名前を変更されると、変更前の結果を、同じシナリオの履歴に表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-007-001
    Scenario: 「注文を取り消すと、在庫を戻す」の名前を「注文を取り消すと、在庫の数を 1 つ戻す」に変更すると、変更前の結果を履歴に表示する
      Given リリース版のテストレポートに、`@scenario-order-cancel-001` のシナリオ「注文を取り消すと、在庫を戻す」の結果がある
      And 同じ識別子のシナリオの名前が、「注文を取り消すと、在庫の数を 1 つ戻す」に変更されている
      When 開発者が、次のリリース版のテストレポートを作成する
      Then 「注文を取り消すと、在庫の数を 1 つ戻す」の履歴に、変更前の結果が表示される

  @CI-WORKFLOW-TEST_REPORT-008
  Rule: test-report.yml は、もしテストスイートの結果の commit が main に無いなら、テストレポートを作成せずに失敗として終了する

    @system-integration @CI-WORKFLOW-TEST_REPORT-008-001
    Scenario: 1 つのテストスイートの結果の commit が main に無いと、そのテストスイートだけを表示して失敗する
      Given テストスイート A の結果の commit が、main に無い
      And テストスイート B の結果の commit が、main にある
      When GitHub が、開発版のテストレポートの作成を開始する
      Then テストレポートの作成が失敗する
      And テストスイート A の名前と commit だけが表示される
      And テストレポートが作成されない

    @system @CI-WORKFLOW-TEST_REPORT-008-002
    Scenario: 2 つのテストスイートの結果の commit が main に無いと、両方のテストスイートを表示して失敗する
      Given テストスイート A と B の結果の commit が、どちらも main に無い
      When GitHub が、開発版のテストレポートの作成を開始する
      Then テストレポートの作成が失敗する
      And テストスイート A と B の名前と commit が表示される
      And テストレポートが作成されない

  @CI-WORKFLOW-TEST_REPORT-009
  Rule: test-report.yml は、リリース版のテストレポートを、プラグインと pecot-actions ごとに、正式版の最新のバージョンのタグの commit から作成する

    @system-integration @CI-WORKFLOW-TEST_REPORT-009-001
    Scenario: 最新のリリースにテストスイートの一覧の無いプラグインがあると、そのプラグインをリリース版のテストレポートから除外する
      Given プラグイン A の最新のリリースに、テストレポートの対象のテストスイートの一覧がある
      And プラグイン B の最新のリリースに、テストレポートの対象のテストスイートの一覧が無い
      When GitHub が、リリース版のテストレポートの作成を開始する
      Then プラグイン A のテストの結果が、最新のリリースの一覧のとおりに含まれる
      And プラグイン B が、テストレポートの対象から除外される

    @system @CI-WORKFLOW-TEST_REPORT-009-002
    Scenario: スキルだけの pecot-coordinator の最新のリリースにテストスイートの一覧があると、そのリリースのテストの結果を含める
      Given pecot-coordinator 0.7.0 に、テストレポートの対象のテストスイートの一覧がある
      When GitHub が、リリース版のテストレポートの作成を開始する
      Then pecot-coordinator のテストの結果が、0.7.0 の結果になる

  @CI-WORKFLOW-TEST_REPORT-010
  Rule: テストレポートは、機能のテストの結果を、製品の「機能別」に、種類と機能の識別子の階層で表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-010-001
    Scenario: pecot-coordinator の `c-start` のシナリオとスキルの共通ルールのテストの結果があると、どちらも「機能別」の「スキル」に表示する
      Given pecot-coordinator の `PC-SKILL-START` に、シナリオの結果が 1 件ある
      And pecot-coordinator に、機能 `PC-SKILL-COMMON` を指定したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果が、pecot-coordinator の「機能別」の「スキル」にある `PC-SKILL-START` の下に表示される
      And テストの結果が、pecot-coordinator の「機能別」の「スキル」にある `PC-SKILL-COMMON` の下に表示される

    @component-integration @CI-WORKFLOW-TEST_REPORT-010-004
    Scenario: `pr_check` に、テスト環境に接続するシナリオと、接続しないシナリオの結果があると、1 つの `PW-MCP-PR_CHECK` の下に表示する
      Given 機能 `pr_check` に、テスト環境に接続するシナリオの結果が 1 件ある
      And 機能 `pr_check` に、テスト環境に接続しないシナリオの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 2 件の結果が、pecot-workflow の「機能別」の「コネクタ」にある 1 つの `PW-MCP-PR_CHECK` の下に表示される

    @component-integration @CI-WORKFLOW-TEST_REPORT-010-008
    Scenario: `issue_check` のシナリオの結果と workflow-core のテストの結果があると、1 つの `PW-MCP-ISSUE_CHECK` の下に表示する
      Given pecot-workflow の `issue_check` に、シナリオの結果が 1 件ある
      And workflow-core に、機能 `PW-MCP-ISSUE_CHECK` を指定したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then pecot-workflow の「機能別」の「コネクタ」の下に、`PW-MCP-ISSUE_CHECK` が 1 つだけ表示される
      And 2 件の結果が、どちらもその下に表示される
      And 一覧の最上位に、workflow-core が表示されない
      And テストのファイルのパスと関数の名前が、一覧に表示されない

    @component-integration @CI-WORKFLOW-TEST_REPORT-010-009
    Scenario: pecot-tools の公開のテストがリリースの動作を確認すると、ci の `CI-WORKFLOW-RELEASE` の下に表示する
      Given pecot-tools に、機能 `CI-WORKFLOW-RELEASE` を指定したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then テストの結果が、ci の「機能別」の「ワークフロー」にある `CI-WORKFLOW-RELEASE` の下に表示される
      And pecot-tools の下に、そのテストの結果が表示されない

    @component-integration @CI-WORKFLOW-TEST_REPORT-010-010
    Scenario: 開発スキルに sandbox-check スキルのテストの結果だけがあると、「機能別」だけを表示する
      Given pecot-workflow に、機能 `DEV_SKILLS-SKILL-SANDBOX_CHECK` を指定したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 開発スキルの下に、「機能別」だけが表示される
      And テストの結果が、開発スキルの「機能別」の「スキル」にある `DEV_SKILLS-SKILL-SANDBOX_CHECK` の下に表示される

    @component-integration @CI-WORKFLOW-TEST_REPORT-010-012
    Scenario: text-rules の文章の検査のシナリオの結果があると、text-rules の「機能別」の「ライブラリ」に表示する
      Given text-rules の `TEXT_RULES-LIBRARY-LINT_TEXT` に、シナリオの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果が、text-rules の「機能別」の「ライブラリ」にある `TEXT_RULES-LIBRARY-LINT_TEXT` の下に表示される
      And pecot-visual の下に、そのシナリオの結果が表示されない

  @CI-WORKFLOW-TEST_REPORT-011
  Rule: テストレポートは、一覧の項目を名前の順に並べる

    @component-integration @CI-WORKFLOW-TEST_REPORT-011-001
    Scenario: pecot-workflow のテストを ci のテストより先に実行すると、ci を pecot-workflow より上に表示する
      Given pecot-workflow のテストの結果が 1 件ある
      And ci に、pecot-workflow のテストより後に実行したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 一覧で、ci が pecot-workflow より上に表示される

  @CI-WORKFLOW-TEST_REPORT-012
  Rule: テストレポートは、すべてのテストの結果に、project とテストの分類で決まる重大度を表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-012-001
    Scenario: pecot-workflow にシナリオ・ID があるテスト・ID の無いテストの結果があると、重大度をすべて normal で表示する
      Given pecot-workflow の `issue_check` に、シナリオの結果が 1 件ある
      And pecot-workflow の分類 mcp に、振る舞いの項目の ID があるテストの結果が 1 件ある
      And pecot-workflow の分類 mcp に、ID の無いテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 3 件の結果の重大度が、すべて normal になる

    @component-integration @CI-WORKFLOW-TEST_REPORT-012-002
    Scenario: 利用者に配布しない ja-writing のテストの結果があると、重大度を minor で表示する
      Given ja-writing に、テストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then テストの結果の重大度が、minor になる

  @CI-WORKFLOW-TEST_REPORT-013
  Rule: テストレポートは、もし step の名前が絵文字の途中で切り詰められているなら、そのテストの結果を、ほかのテストの結果と一緒に表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-013-001
    Scenario: 1 件のテストの step の名前が「😀」の途中で切り詰められていると、2 件のテストの結果をどちらも表示する
      Given テストの結果が 2 件ある
      And 1 件のテストの step の名前が、「😀」の途中で切り詰められている
      When 開発者が、テストレポートを作成する
      Then 2 件のテストの結果が、どちらも表示される

  @CI-WORKFLOW-TEST_REPORT-014
  Rule: テストレポートは、シナリオの結果を、機能の下の「カスタマーテスト」に、要件の識別子とシナリオの識別子の階層で表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-014-001
    Scenario: 要件 `PW-MCP-ISSUE_CHECK-002` に 3 件のシナリオの結果があると、要件の下にシナリオの識別子ごとに表示する
      Given `PW-MCP-ISSUE_CHECK-002` の 3 件のシナリオに、結果が 1 件ずつある
      When 開発者が、テストレポートを作成する
      Then `PW-MCP-ISSUE_CHECK` の「カスタマーテスト」の下に、`PW-MCP-ISSUE_CHECK-002` が 1 つだけ表示される
      And その下に、3 件のシナリオの識別子が、識別子の順に表示される
      And それぞれの識別子の下に、そのシナリオの結果だけが表示される
      And 要件の行に、Rule の文が表示されない

    @component-integration @CI-WORKFLOW-TEST_REPORT-014-002
    Scenario: 1 つの要件に、コンポーネントテストとシステム統合テストのシナリオの結果があると、1 つの要件の下に表示する
      Given 1 つの要件に、コンポーネントテストのシナリオの結果が 1 件ある
      And 同じ要件に、システム統合テストのシナリオの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 2 件の結果が、「カスタマーテスト」の 1 つの要件の下に表示される
      And 「プログラマーテスト」の下に、2 件の結果が表示されない

  @CI-WORKFLOW-TEST_REPORT-015
  Rule: テストレポートは、シナリオではないテストの結果を、機能の下の「プログラマーテスト」に、テストレベルごとに表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-015-001
    Scenario: `issue_check` にコンポーネントテストとコンポーネント統合テストの結果があると、「プログラマーテスト」の下に、テストレベルごとに表示する
      Given 機能 `PW-MCP-ISSUE_CHECK` を指定した、コンポーネントテストの結果が 1 件ある
      And 同じ機能を指定した、コンポーネント統合テストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then `PW-MCP-ISSUE_CHECK` の「プログラマーテスト」の下に、「コンポーネントテスト」と「コンポーネント統合テスト」が表示される
      And それぞれの下に、そのテストレベルの結果だけが表示される

  @CI-WORKFLOW-TEST_REPORT-016
  Rule: テストレポートは、製品の全体に適用する要件のテストの結果を、製品の「共通」に、識別子ごとに表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-016-001
    Scenario: pecot-workflow と pecot-visual に信頼性のテストの結果があると、それぞれの製品の「共通」に表示する
      Given pecot-workflow に、機能 `PW-ALL-RELIABILITY` を指定したテストの結果が 1 件ある
      And pecot-visual の `PV-ALL-RELIABILITY` に、シナリオの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then pecot-workflow の「共通」の `PW-ALL-RELIABILITY` に、pecot-workflow の結果だけが表示される
      And pecot-visual の「共通」の `PV-ALL-RELIABILITY` に、pecot-visual の結果だけが表示される

    @component-integration @CI-WORKFLOW-TEST_REPORT-016-002
    Scenario: pecot-workflow に信頼性とコネクタの共通ルールのテストの結果があると、「共通」と「機能別」に分割して表示する
      Given pecot-workflow に、機能 `PW-ALL-RELIABILITY` を指定したテストの結果が 1 件ある
      And pecot-workflow に、機能 `PW-MCP-COMMON` を指定したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 「共通」の下に、`PW-ALL-RELIABILITY` だけが表示される
      And 「機能別」の下に、「コネクタ」だけが表示される

  @CI-WORKFLOW-TEST_REPORT-017
  Rule: テストレポートは、失敗の分類で、テストの結果を製品ごとに表示する

    @component-integration @CI-WORKFLOW-TEST_REPORT-017-001
    Scenario: pecot-workflow と workflow-core のテストが 1 件ずつ失敗すると、失敗の分類で、1 つの pecot-workflow の下に表示する
      Given pecot-workflow と workflow-core に、pecot-workflow の機能を指定した、重大度が同じテストの失敗の結果が 1 件ずつある
      When 開発者が、テストレポートを作成する
      Then 失敗の分類の「製品の不具合」に、pecot-workflow が 1 つだけ表示される
      And 2 件の結果が、その下に表示される
