Feature: テストレポート

  @REPO-WORKFLOW-TEST_REPORT-001
  Rule: テストレポートは、要件ごとの結果の数を `test-report/requirements.json` に記載する

    @component-integration @REPO-WORKFLOW-TEST_REPORT-001-001
    Scenario: 結果のある要件と結果の無い要件があると、結果のある要件の件数だけを記載する
      Given 要件 `req-a-001` のテストの結果が、2 件ある
      And 要件の識別子ではないタグのテストの結果が、1 件ある
      And 要件 `req-a-002` のテストの結果が無い
      When 開発者が、テストレポートを作成する
      Then `requirements.json` の `req-a-001` の件数が、2 件になる
      And `requirements.json` に、ほかの要件の件数が無い

    @component-integration @REPO-WORKFLOW-TEST_REPORT-001-002
    Scenario: @eval のシナリオに実行の記録があると、記録の結果を要件の件数に含める
      Given 要件 `req-sample-001` の @eval のシナリオに、実行の記録がある
      When 開発者が、@eval のシナリオの記録を含むテストレポートを作成する
      Then 実行の記録の結果が、要件 `req-sample-001` の結果として記録される
      And `requirements.json` の `req-sample-001` の件数が、1 件になる

  @REPO-WORKFLOW-TEST_REPORT-002
  Rule: テストレポートは、テスト環境につなぐ target の Scenario ごとに、その Scenario を最後に実行した結果を表示する

    @component @REPO-WORKFLOW-TEST_REPORT-002-001
    Scenario: CI が一部のシナリオだけを実行すると、実行しなかったシナリオの前の結果も表示する
      Given マージされた PR の CI が、`test-features-github` のシナリオを 1 つだけ実行した
      When GitHub が、テストレポートに表示する結果の取得を開始する
      Then 実行したシナリオの結果が、その CI の結果になる
      And 実行しなかったシナリオの結果が、前の結果のまま残る

    @component @REPO-WORKFLOW-TEST_REPORT-002-002
    Scenario: マージされた PR がシナリオを削除すると、削除したシナリオの結果を表示しない
      Given マージされた PR が、`test-features-github` のシナリオを 1 つ削除している
      When GitHub が、テストレポートに表示する結果の取得を開始する
      Then 削除したシナリオの結果が、テストレポートに表示する結果から除外される

  @REPO-WORKFLOW-TEST_REPORT-003
  Rule: テストレポートを作成する run は、結果の無い Scenario を、テスト環境につなぐ target でも実行する

    @component @REPO-WORKFLOW-TEST_REPORT-003-001
    Scenario: テスト環境に接続するテストスイートの結果が無いと、開発版のテストレポートの作成のときに実行する
      Given `test-features-github` に、前の開発版のテストレポートの結果が無い
      When GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する
      Then 実行するテストスイートが、`test-features-github` だけになる

    @component @REPO-WORKFLOW-TEST_REPORT-003-002
    Scenario: リリースの対象に、テスト環境に接続するテストスイートがあると、リリース版のテストレポートの作成のときに実行する
      Given リリース版のテストレポートの対象に、`test-features-github` がある
      When GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する
      Then 実行するテストスイートに、`test-features-github` が含まれる

  @REPO-WORKFLOW-TEST_REPORT-004
  Rule: テストレポートは、テストの結果を ISTQB のテストレベルで集計する

    @component-integration @REPO-WORKFLOW-TEST_REPORT-004-001
    Scenario: テストのファイルのテストレベルが system に設定されていると、テストの結果のテストレベルを system にする
      Given テストのファイルのテストレベルが、system に設定されている
      When 開発者が、そのファイルのテストの結果を記録する
      Then テストの結果のテストレベルが、system になる

  @REPO-WORKFLOW-TEST_REPORT-005
  Rule: テストレポートのテストピラミッドは、テストの独立性が高い順に下からテストレベルを並べる

    @component-integration @REPO-WORKFLOW-TEST_REPORT-005-001
    Scenario: 4 つのテストレベルのテストの結果があると、テストピラミッドを独立性が高い順に下から表示する
      Given 4 つのテストレベルのテストの結果が、1 件ずつある
      When 開発者が、テストレポートのグラフを作成する
      Then テストピラミッドに、下から component・component-integration・system・system-integration の順にテストレベルが表示される
      And テストピラミッドのほかのグラフが表示される

  @REPO-WORKFLOW-TEST_REPORT-006
  Rule: テストレポートは、シナリオの結果に、要件・シナリオ・機能の識別子をタグで表示する

    @component-integration @REPO-WORKFLOW-TEST_REPORT-006-001
    Scenario: `issue_check.feature` に `@scenario-issue_check-001` のシナリオの結果があると、シナリオと機能の識別子のタグを表示する
      Given `issue_check.feature` に、`@scenario-issue_check-001` のシナリオの結果がある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果に、タグ `@scenario-issue_check-001` が表示される
      And シナリオの結果に、タグ `@feature-issue_check` が表示される

    @component-integration @REPO-WORKFLOW-TEST_REPORT-006-002
    Scenario: 要件 `REPO-WORKFLOW-RELEASE-001` の 1 つ目のシナリオの結果があると、要件・シナリオ・機能の識別子のタグを表示する
      Given `repo-workflow-release.feature` の要件 `REPO-WORKFLOW-RELEASE-001` に、1 つ目のシナリオの結果がある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果に、タグ `@REPO-WORKFLOW-RELEASE-001` が表示される
      And シナリオの結果に、タグ `@REPO-WORKFLOW-RELEASE-001-001` が表示される
      And シナリオの結果に、タグ `@REPO-WORKFLOW-RELEASE` が表示される

  @REPO-WORKFLOW-TEST_REPORT-007
  Rule: リリース版のテストレポートは、シナリオの名前を変更されると、変更前の結果を、同じシナリオの履歴に表示する

    @component-integration @REPO-WORKFLOW-TEST_REPORT-007-001
    Scenario: 「注文を取り消すと、在庫を戻す」の名前を「注文を取り消すと、在庫の数を 1 つ戻す」に変更すると、変更前の結果を履歴に表示する
      Given リリース版のテストレポートに、`@scenario-order-cancel-001` のシナリオ「注文を取り消すと、在庫を戻す」の結果がある
      And 同じ識別子のシナリオの名前が、「注文を取り消すと、在庫の数を 1 つ戻す」に変更されている
      When 開発者が、次のリリース版のテストレポートを作成する
      Then 「注文を取り消すと、在庫の数を 1 つ戻す」の履歴に、変更前の結果が表示される

  @REPO-WORKFLOW-TEST_REPORT-008
  Rule: test-report.yml は、もしテストスイートの結果の commit が main に無いなら、テストレポートを作成せずに失敗として終了する

    @system-integration @REPO-WORKFLOW-TEST_REPORT-008-001
    Scenario: 1 つのテストスイートの結果の commit が main に無いと、そのテストスイートだけを表示して失敗する
      Given テストスイート A の結果の commit が、main に無い
      And テストスイート B の結果の commit が、main にある
      When GitHub が、開発版のテストレポートの作成を開始する
      Then テストレポートの作成が失敗する
      And テストスイート A の名前と commit だけが表示される
      And テストレポートが作成されない

    @system @REPO-WORKFLOW-TEST_REPORT-008-002
    Scenario: 2 つのテストスイートの結果の commit が main に無いと、両方のテストスイートを表示して失敗する
      Given テストスイート A と B の結果の commit が、どちらも main に無い
      When GitHub が、開発版のテストレポートの作成を開始する
      Then テストレポートの作成が失敗する
      And テストスイート A と B の名前と commit が表示される
      And テストレポートが作成されない

  @REPO-WORKFLOW-TEST_REPORT-009
  Rule: test-report.yml は、リリース版のテストレポートを、プラグインと pecot-actions ごとに、正式版の最新のバージョンのタグの commit から作成する

    @system-integration @REPO-WORKFLOW-TEST_REPORT-009-001
    Scenario: 最新のリリースにテストスイートの一覧の無いプラグインがあると、そのプラグインをリリース版のテストレポートから除外する
      Given プラグイン A の最新のリリースに、テストレポートの対象のテストスイートの一覧がある
      And プラグイン B の最新のリリースに、テストレポートの対象のテストスイートの一覧が無い
      When GitHub が、リリース版のテストレポートの作成を開始する
      Then プラグイン A のテストの結果が、最新のリリースの一覧のとおりに含まれる
      And プラグイン B が、テストレポートの対象から除外される

    @system @REPO-WORKFLOW-TEST_REPORT-009-002
    Scenario: スキルだけの pecot-coordinator の最新のリリースにテストスイートの一覧があると、そのリリースのテストの結果を含める
      Given pecot-coordinator 0.7.0 に、テストレポートの対象のテストスイートの一覧がある
      When GitHub が、リリース版のテストレポートの作成を開始する
      Then pecot-coordinator のテストの結果が、0.7.0 の結果になる

  @REPO-WORKFLOW-TEST_REPORT-010
  Rule: テストレポートは、すべてのテストの結果を、project・テストの分類・ファイル・見出しの階層で表示する

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-001
    Scenario: pecot-coordinator の `c-start` のシナリオとスキルの書式のテストの結果があると、それぞれを features と skills の下に表示する
      Given pecot-coordinator の機能 `c-start` に、シナリオの結果が 1 件ある
      And pecot-coordinator の `tests/skills/skill-format.test.ts` の見出し「スキルの frontmatter」に、テストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then `c-start` のシナリオの結果が、pecot-coordinator の features の `c-start` の下に表示される
      And テストの結果が、pecot-coordinator の skills の `tests/skills/skill-format.test.ts` の「スキルの frontmatter」の下に表示される

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-002
    Scenario: pecot-workflow と pecot-visual に「外部インタフェース」という名前の機能があると、それぞれの project の下に表示する
      Given pecot-workflow の機能「外部インタフェース」に、シナリオの結果が 1 件ある
      And pecot-visual の機能「外部インタフェース」に、シナリオの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 一覧の最上位が、pecot-workflow と pecot-visual の 2 つだけになる
      And それぞれの project の「外部インタフェース」に、その project のシナリオだけが表示される

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-003
    Scenario: `issue_check` の 2 つの Rule にシナリオが 1 件ずつあると、それぞれの Rule の下に表示する
      Given 機能 `issue_check` の 2 つの Rule に、シナリオの結果が 1 件ずつある
      When 開発者が、テストレポートを作成する
      Then `issue_check` の下に、2 つの Rule の文が表示される
      And それぞれの Rule の下に、その Rule のシナリオだけが表示される

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-004
    Scenario: `pr_check` に、テスト環境に接続するシナリオと、接続しないシナリオの結果があると、1 つの `pr_check` の下に表示する
      Given 機能 `pr_check` に、テスト環境に接続するシナリオの結果が 1 件ある
      And 機能 `pr_check` に、テスト環境に接続しないシナリオの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 2 件の結果が、pecot-workflow の features にある 1 つの `pr_check` の下に表示される

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-005
    Scenario: 見出しの無い `publish-mcp-dist.bats` のテストの結果があると、ファイルの直下に表示する
      Given pecot-tools の `cli/tests/release/publish-mcp-dist.bats` に、見出しの無いテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then テストの結果が、pecot-tools の release の `cli/tests/release/publish-mcp-dist.bats` の直下に表示される

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-006
    Scenario: 振る舞いの項目の ID がある `pr-wait.test.ts` のテストの結果があると、ファイル `cli/tests/interface/pr-wait.test.ts` の下に表示する
      Given pecot-workflow の `cli/tests/interface/pr-wait.test.ts` に、振る舞いの項目の ID があるテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then テストの結果が、pecot-workflow の mcp の `cli/tests/interface/pr-wait.test.ts` の下に表示される
      And 振る舞いの項目の ID が、一覧に表示されない

    @component-integration @REPO-WORKFLOW-TEST_REPORT-010-007
    Scenario: テスト環境に接続するシナリオの Rule の文だけを変更すると、前の結果を変更後の Rule の下に表示する
      Given テスト環境に接続するシナリオの前の結果が、変更前の Rule の文で記録されている
      And マージされた PR が、そのシナリオの Rule の文だけを変更している
      When GitHub が、開発版のテストレポートを作成する
      Then そのシナリオの前の結果が、変更後の Rule の下に表示される
      And 変更前の Rule の文が、一覧に表示されない

  @REPO-WORKFLOW-TEST_REPORT-011
  Rule: テストレポートは、一覧の項目を名前の順に並べる

    @component-integration @REPO-WORKFLOW-TEST_REPORT-011-001
    Scenario: pecot-workflow のテストを ci のテストより先に実行すると、ci を pecot-workflow より上に表示する
      Given pecot-workflow のテストの結果が 1 件ある
      And ci に、pecot-workflow のテストより後に実行したテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 一覧で、ci が pecot-workflow より上に表示される

  @REPO-WORKFLOW-TEST_REPORT-012
  Rule: テストレポートは、すべてのテストの結果に、project とテストの分類で決まる重大度を表示する

    @component-integration @REPO-WORKFLOW-TEST_REPORT-012-001
    Scenario: pecot-workflow にシナリオ・ID があるテスト・ID の無いテストの結果があると、重大度をすべて normal で表示する
      Given pecot-workflow の機能 `issue_check` に、シナリオの結果が 1 件ある
      And pecot-workflow の分類 mcp に、振る舞いの項目の ID があるテストの結果が 1 件ある
      And pecot-workflow の分類 mcp に、ID の無いテストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then 3 件の結果の重大度が、すべて normal になる

    @component-integration @REPO-WORKFLOW-TEST_REPORT-012-002
    Scenario: 利用者に配布しない ja-writing のテストの結果があると、重大度を minor で表示する
      Given ja-writing に、テストの結果が 1 件ある
      When 開発者が、テストレポートを作成する
      Then テストの結果の重大度が、minor になる

  @REPO-WORKFLOW-TEST_REPORT-013
  Rule: 開発版のテストレポートは、CI が実行しなかったテストスイートも含めて、レポートの対象のすべてのテストスイートの結果を含む

    @system-integration @REPO-WORKFLOW-TEST_REPORT-013-001
    Scenario: 前の開発版に結果のあるテストスイートを CI が実行しないと、前の開発版の結果を使用する
      Given main の commit の CI が、`pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果がある
      When GitHub が、開発版のテストレポートに使用する結果の収集を開始する
      Then 前の開発版から、`pecot-tools:test-mcp` の結果が取得される
      And テストレポートの作成のときに、`pecot-tools:test-mcp` が実行されない

    @system-integration @REPO-WORKFLOW-TEST_REPORT-013-002
    Scenario: 前の開発版に結果の無いテストスイートを CI が実行しないと、テストレポートの作成のときに実行する
      Given main の commit の CI が、`pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果が無い
      When GitHub が、開発版のテストレポートに使用する結果の収集を開始する
      Then テストレポートの作成のときに、`pecot-tools:test-mcp` が main の commit で実行される

    @system-integration @REPO-WORKFLOW-TEST_REPORT-013-003
    Scenario: 1 つのテストスイートのシナリオを PR と main で分けて実行すると、両方のシナリオの結果を使用する
      Given PR の CI が、`ci:test-features` のシステムテストのシナリオを実行した
      And main の CI が、`ci:test-features` のシステム統合テストのシナリオを実行した
      When GitHub が、開発版のテストレポートに使用する結果の収集を開始する
      Then `ci:test-features` のシステムテストのシナリオの結果が取得される
      And `ci:test-features` のシステム統合テストのシナリオの結果が取得される
