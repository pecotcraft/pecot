Feature: テスト

  @req-ci-test-001
  Rule: CI は、もし変更が影響するテストスイートか lint が成功していないなら、必須のチェックを失敗にする

    @system @scenario-ci-test-001
    Scenario: PR のテストスイートが 1 つ失敗すると、必須のチェックが失敗する
      Given PR の CI で、lint がすべて成功している
      And PR の CI で、`pecot-workflow:test-mcp` が失敗している
      When GitHub が、テストスイートの結果の集計を開始する
      Then PR の必須のチェックが失敗する
      And 失敗したテストスイートとして、`pecot-workflow:test-mcp` が表示される

    @system @scenario-ci-test-002
    Scenario: PR の変更の影響を受けるテストスイートが実行されないと、必須のチェックが失敗する
      Given PR の変更が、`pecot-tools:test-mcp` に影響する
      And PR の CI で、`pecot-tools:test-mcp` が実行されていない
      When GitHub が、テストスイートの結果の集計を開始する
      Then PR の必須のチェックが失敗する
      And 実行されていないテストスイートとして、`pecot-tools:test-mcp` が表示される

  @req-ci-test-002
  Rule: CI は、開発者が使用する開発コンテナと同じ環境で、テストと lint を実行する

    @system-integration @scenario-ci-test-003
    Scenario: PR が開発コンテナの定義を変更すると、変更後の定義の開発コンテナでテストスイートを実行する
      Given PR が、開発コンテナの定義を変更している
      And 変更後の定義のイメージが、レジストリに無い
      When GitHub が、PR のテストスイートを実行する環境の作成を開始する
      Then 変更後の定義から作成した開発コンテナが起動する

  @req-ci-test-003
  Rule: 取り消された実行がテスト環境に残したリポジトリは、次の実行が削除する

    @system @scenario-ci-test-004
    Scenario: 取り消された実行のリポジトリがテスト環境に残っていると、そのリポジトリだけを削除する
      Given テスト環境に、取り消された実行のリポジトリがある
      And テスト環境に、実行中の実行のリポジトリがある
      When GitHub が、テスト環境に接続するテストスイートの実行を開始する
      Then 取り消された実行のリポジトリが削除される
      And 実行中の実行のリポジトリが残る

  @req-ci-test-004
  Rule: 開発版のテストレポートは、CI が実行しなかったテストスイートも含めて、レポートの対象のすべてのテストスイートの結果を含む

    @system-integration @scenario-ci-test-005
    Scenario: 前の開発版に結果のあるテストスイートを CI が実行しないと、前の開発版の結果を使用する
      Given main の commit の CI が、`pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果がある
      When GitHub が、開発版のテストレポートに使用する結果の収集を開始する
      Then 前の開発版から、`pecot-tools:test-mcp` の結果が取得される
      And テストレポートの作成のときに、`pecot-tools:test-mcp` が実行されない

    @system-integration @scenario-ci-test-006
    Scenario: 前の開発版に結果の無いテストスイートを CI が実行しないと、テストレポートの作成のときに実行する
      Given main の commit の CI が、`pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果が無い
      When GitHub が、開発版のテストレポートに使用する結果の収集を開始する
      Then テストレポートの作成のときに、`pecot-tools:test-mcp` が main の commit で実行される

    @system-integration @scenario-ci-test-007
    Scenario: 1 つのテストスイートのシナリオを PR と main で分けて実行すると、両方のシナリオの結果を使用する
      Given PR の CI が、`ci:test-features` のシステムテストのシナリオを実行した
      And main の CI が、`ci:test-features` のシステム統合テストのシナリオを実行した
      When GitHub が、開発版のテストレポートに使用する結果の収集を開始する
      Then `ci:test-features` のシステムテストのシナリオの結果が取得される
      And `ci:test-features` のシステム統合テストのシナリオの結果が取得される

  @req-ci-test-005
  Rule: CI は、PR かマージキューで実行されると、変更が影響するテストスイートを、システム統合テストを除いて実行する

    @system @scenario-ci-test-008
    Scenario: PR が CI の処理を変更すると、`ci:test-features` のシステムテストのシナリオだけを実行する
      Given PR が、CI の処理を変更している
      And `ci:test-features` に、システムテストのシナリオとシステム統合テストのシナリオがある
      When GitHub が、PR のテストスイートの実行を開始する
      Then システムテストのシナリオが実行される
      And システム統合テストのシナリオが実行されない

    @system @scenario-ci-test-009
    Scenario: PR がシステム統合テストのシナリオだけを変更すると、変更したシナリオのテストスイートを実行しない
      Given PR が、`pecot-workflow:test-features-github` のシステム統合テストのシナリオを 1 つだけ変更している
      When GitHub が、PR で実行するテストスイートの選択を開始する
      Then `pecot-workflow:test-features-github` が選択されない

    @system @scenario-ci-test-010
    Scenario: マージキューの PR が影響するテストスイートにシステム統合テストのシナリオしか無いと、そのテストスイートを実行しない
      Given マージキューの PR が、リリースのバージョンを更新する処理を変更している
      And `nx-release:test-features` のシナリオが、すべてシステム統合テストになっている
      When GitHub が、マージキューで実行するテストスイートの選択を開始する
      Then `nx-release:test-features` が選択されない
      And `nx-release:test-lib` が選択される

  @req-ci-test-006
  Rule: CI は、main に commit が追加されると、変更が影響するシステム統合テストを実行する

    @system @scenario-ci-test-011
    Scenario: CI の処理を変更した commit を main に追加すると、`ci:test-features` のシステム統合テストのシナリオだけを実行する
      Given CI の処理を変更した commit が、main に追加された
      And `ci:test-features` に、システムテストのシナリオとシステム統合テストのシナリオがある
      When GitHub が、main のテストスイートの実行を開始する
      Then システム統合テストのシナリオが実行される
      And システムテストのシナリオが実行されない

    @system @scenario-ci-test-012
    Scenario: main の前回の実行が失敗すると、前回の変更が影響するテストスイートも実行する
      Given CI の処理を変更した commit のシステム統合テストが、main で失敗した
      And その後に、pecot-tools のソースコードだけを変更した commit が、main に追加された
      When GitHub が、main で実行するテストスイートの選択を開始する
      Then `ci:test-features` と `pecot-tools:test-features-aws` だけが選択される

  @req-ci-test-007
  Rule: CI は、もし main のシステム統合テストが失敗したなら、main の実行を失敗として終了する

    @system @scenario-ci-test-013
    Scenario: main のテストスイートが 1 つ失敗すると、main の実行が失敗する
      Given main の CI で、`pecot-actions:test-features-github` が失敗している
      And main の CI で、ほかのテストスイートがすべて成功している
      When GitHub が、テストスイートの結果の集計を開始する
      Then main の実行が失敗する
      And 失敗したテストスイートとして、`pecot-actions:test-features-github` が表示される
