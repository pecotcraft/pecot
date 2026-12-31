Feature: test-report.yml

  @req-test-report-yml-001
  Rule: テストレポートは、要件ごとの結果の数を `test-report/requirements.json` に記載する

    @component-integration @scenario-test-report-yml-001
    Scenario: 結果のある要件と結果の無い要件があると、結果のある要件の件数だけを記載する
      Given 要件 `req-a-001` のテストの結果が、2 件ある
      And 要件の識別子ではないタグのテストの結果が、1 件ある
      And 要件 `req-a-002` のテストの結果が無い
      When 開発者が、テストレポートを作成する
      Then `requirements.json` の `req-a-001` の件数が、2 件になる
      And `requirements.json` に、ほかの要件の件数が無い

    @component-integration @scenario-test-report-yml-002
    Scenario: @eval のシナリオに実行の記録があると、記録の結果を要件の件数に含める
      Given 要件 `req-sample-001` の @eval のシナリオに、実行の記録がある
      When 開発者が、@eval のシナリオの記録を含むテストレポートを作成する
      Then 実行の記録の結果が、要件 `req-sample-001` の結果として記録される
      And `requirements.json` の `req-sample-001` の件数が、1 件になる

  @req-test-report-yml-002
  Rule: テストレポートは、テスト環境につなぐ target の Scenario ごとに、その Scenario を最後に実行した結果を表示する

    @component @scenario-test-report-yml-003
    Scenario: CI が一部のシナリオだけを実行すると、実行しなかったシナリオの前の結果も表示する
      Given マージされた PR の CI が、`test-features-github` のシナリオを 1 つだけ実行した
      When GitHub が、テストレポートに表示する結果の取得を開始する
      Then 実行したシナリオの結果が、その CI の結果になる
      And 実行しなかったシナリオの結果が、前の結果のまま残る

    @component @scenario-test-report-yml-004
    Scenario: マージされた PR がシナリオを削除すると、削除したシナリオの結果を表示しない
      Given マージされた PR が、`test-features-github` のシナリオを 1 つ削除している
      When GitHub が、テストレポートに表示する結果の取得を開始する
      Then 削除したシナリオの結果が、テストレポートに表示する結果から除外される

  @req-test-report-yml-003
  Rule: テストレポートを作成する run は、結果の無い Scenario を、テスト環境につなぐ target でも実行する

    @component @scenario-test-report-yml-005
    Scenario: テスト環境に接続するテストスイートの結果が無いと、開発版のテストレポートの作成のときに実行する
      Given `test-features-github` に、前の開発版のテストレポートの結果が無い
      When GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する
      Then 実行するテストスイートが、`test-features-github` だけになる

    @component @scenario-test-report-yml-006
    Scenario: リリースの対象に、テスト環境に接続するテストスイートがあると、リリース版のテストレポートの作成のときに実行する
      Given リリース版のテストレポートの対象に、`test-features-github` がある
      When GitHub が、テストレポートの作成のために実行するテストスイートの選択を開始する
      Then 実行するテストスイートに、`test-features-github` が含まれる

  @req-test-report-yml-004
  Rule: テストレポートは、テストの結果を ISTQB のテストレベルで集計する

    @component-integration @scenario-test-report-yml-007
    Scenario: テストのファイルのテストレベルが system に設定されていると、テストの結果のテストレベルを system にする
      Given テストのファイルのテストレベルが、system に設定されている
      When 開発者が、そのファイルのテストの結果を記録する
      Then テストの結果のテストレベルが、system になる

  @req-test-report-yml-005
  Rule: テストレポートのテストピラミッドは、テストの独立性が高い順に下からテストレベルを並べる

    @component-integration @scenario-test-report-yml-008
    Scenario: 4 つのテストレベルのテストの結果があると、テストピラミッドを独立性が高い順に下から表示する
      Given 4 つのテストレベルのテストの結果が、1 件ずつある
      When 開発者が、テストレポートのグラフを作成する
      Then テストピラミッドに、下から component・component-integration・system・system-integration の順にテストレベルが表示される
      And テストピラミッドのほかのグラフが表示される

  @req-test-report-yml-006
  Rule: テストレポートは、シナリオの結果に、シナリオの識別子と機能の識別子をタグで表示する

    @component-integration @scenario-test-report-yml-009
    Scenario: `issue_check.feature` に `@scenario-issue_check-001` のシナリオの結果があると、シナリオと機能の識別子のタグを表示する
      Given `issue_check.feature` に、`@scenario-issue_check-001` のシナリオの結果がある
      When 開発者が、テストレポートを作成する
      Then シナリオの結果に、タグ `@scenario-issue_check-001` が表示される
      And シナリオの結果に、タグ `@feature-issue_check` が表示される

  @req-test-report-yml-007
  Rule: リリース版のテストレポートは、シナリオの名前を変更されると、変更前の結果を、同じシナリオの履歴に表示する

    @component-integration @scenario-test-report-yml-010
    Scenario: 「注文を取り消すと、在庫を戻す」の名前を「注文を取り消すと、在庫の数を 1 つ戻す」に変更すると、変更前の結果を履歴に表示する
      Given リリース版のテストレポートに、`@scenario-order-cancel-001` のシナリオ「注文を取り消すと、在庫を戻す」の結果がある
      And 同じ識別子のシナリオの名前が、「注文を取り消すと、在庫の数を 1 つ戻す」に変更されている
      When 開発者が、次のリリース版のテストレポートを作成する
      Then 「注文を取り消すと、在庫の数を 1 つ戻す」の履歴に、変更前の結果が表示される
