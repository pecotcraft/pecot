Feature: CI

  @REPO-WORKFLOW-CI-001
  Rule: CI は、シナリオの実行が完了すると、Cucumber Messages の結果を、実行の artifact に保存する

    @component-integration @REPO-WORKFLOW-CI-001-001
    Scenario: PR の CI がシナリオを実行すると、Cucumber Messages のファイルを artifact からダウンロードできる
      Given シナリオを変更した PR がある
      When GitHub が、PR の CI を実行する
      Then CI の実行の artifact に、実行したシナリオの結果の Cucumber Messages のファイルがある

    @component-integration @REPO-WORKFLOW-CI-001-002
    Scenario: PR の CI でシナリオが 1 つ失敗すると、失敗したシナリオの結果を artifact からダウンロードできる
      Given 失敗するシナリオを追加した PR がある
      When GitHub が、PR の CI を実行する
      Then CI の実行の artifact に、失敗したシナリオの結果の Cucumber Messages のファイルがある

  @REPO-WORKFLOW-CI-002
  Rule: 配布物を変更する PR は、version plan が無ければ、main に追加しない

    @system-integration @REPO-WORKFLOW-CI-002-001
    Scenario: version plan の無い PR が pecot-tools の配布物を変更すると、必須のチェックが失敗する
      Given PR が、pecot-tools の配布物のソースコードを変更している
      And PR に、version plan が無い
      When GitHub が、PR の version plan の確認を開始する
      Then version plan の必須のチェックが失敗する

  @REPO-WORKFLOW-CI-003
  Rule: CI は、もし変更が影響するテストスイートか lint が成功していないなら、必須のチェックを失敗にする

    @system @REPO-WORKFLOW-CI-003-001
    Scenario: PR のテストスイートが 1 つ失敗すると、必須のチェックが失敗する
      Given PR の CI で、lint がすべて成功している
      And PR の CI で、`pecot-workflow:test-mcp` が失敗している
      When GitHub が、テストスイートの結果の集計を開始する
      Then PR の必須のチェックが失敗する
      And 失敗したテストスイートとして、`pecot-workflow:test-mcp` が表示される

    @system @REPO-WORKFLOW-CI-003-002
    Scenario: PR の変更の影響を受けるテストスイートが実行されないと、必須のチェックが失敗する
      Given PR の変更が、`pecot-tools:test-mcp` に影響する
      And PR の CI で、`pecot-tools:test-mcp` が実行されていない
      When GitHub が、テストスイートの結果の集計を開始する
      Then PR の必須のチェックが失敗する
      And 実行されていないテストスイートとして、`pecot-tools:test-mcp` が表示される

  @REPO-WORKFLOW-CI-004
  Rule: CI は、開発者が使用する開発コンテナと同じ環境で、テストと lint を実行する

    @system-integration @REPO-WORKFLOW-CI-004-001
    Scenario: PR が開発コンテナの定義を変更すると、変更後の定義の開発コンテナでテストスイートを実行する
      Given PR が、開発コンテナの定義を変更している
      And 変更後の定義のイメージが、レジストリに無い
      When GitHub が、PR のテストスイートを実行する環境の作成を開始する
      Then 変更後の定義から作成した開発コンテナが起動する

  @REPO-WORKFLOW-CI-005
  Rule: 取り消された実行がテスト環境に残したリポジトリは、次の実行が削除する

    @system @REPO-WORKFLOW-CI-005-001
    Scenario: 取り消された実行のリポジトリがテスト環境に残っていると、そのリポジトリだけを削除する
      Given テスト環境に、取り消された実行のリポジトリがある
      And テスト環境に、実行中の実行のリポジトリがある
      When GitHub が、テスト環境に接続するテストスイートの実行を開始する
      Then 取り消された実行のリポジトリが削除される
      And 実行中の実行のリポジトリが残る

  @REPO-WORKFLOW-CI-006
  Rule: CI は、PR かマージキューで実行されると、変更が影響するテストスイートを、システム統合テストを除いて実行する

    @system @REPO-WORKFLOW-CI-006-001
    Scenario: PR が CI の処理を変更すると、`ci:test-features` のシステムテストのシナリオだけを実行する
      Given PR が、CI の処理を変更している
      And `ci:test-features` に、システムテストのシナリオとシステム統合テストのシナリオがある
      When GitHub が、PR のテストスイートの実行を開始する
      Then システムテストのシナリオが実行される
      And システム統合テストのシナリオが実行されない

    @system @REPO-WORKFLOW-CI-006-002
    Scenario: PR がシステム統合テストのシナリオだけを変更すると、変更したシナリオのテストスイートを実行しない
      Given PR が、`pecot-workflow:test-features-github` のシステム統合テストのシナリオを 1 つだけ変更している
      When GitHub が、PR で実行するテストスイートの選択を開始する
      Then `pecot-workflow:test-features-github` が選択されない

    @system @REPO-WORKFLOW-CI-006-003
    Scenario: マージキューの PR が影響するテストスイートにシステム統合テストのシナリオしか無いと、そのテストスイートを実行しない
      Given マージキューの PR が、リリースのバージョンを更新する処理を変更している
      And `nx-release:test-features` のシナリオが、すべてシステム統合テストになっている
      When GitHub が、マージキューで実行するテストスイートの選択を開始する
      Then `nx-release:test-features` が選択されない
      And `nx-release:test-lib` が選択される

  @REPO-WORKFLOW-CI-007
  Rule: CI は、main に commit が追加されると、変更が影響するシステム統合テストを実行する

    @system @REPO-WORKFLOW-CI-007-001
    Scenario: CI の処理を変更した commit を main に追加すると、`ci:test-features` のシステム統合テストのシナリオだけを実行する
      Given CI の処理を変更した commit が、main に追加された
      And `ci:test-features` に、システムテストのシナリオとシステム統合テストのシナリオがある
      When GitHub が、main のテストスイートの実行を開始する
      Then システム統合テストのシナリオが実行される
      And システムテストのシナリオが実行されない

    @system @REPO-WORKFLOW-CI-007-002
    Scenario: main の前回の実行が失敗すると、前回の変更が影響するテストスイートも実行する
      Given CI の処理を変更した commit のシステム統合テストが、main で失敗した
      And その後に、pecot-tools のソースコードだけを変更した commit が、main に追加された
      When GitHub が、main で実行するテストスイートの選択を開始する
      Then `ci:test-features` と `pecot-tools:test-features-aws` だけが選択される

  @REPO-WORKFLOW-CI-008
  Rule: CI は、もし main のシステム統合テストが失敗したなら、main の実行を失敗として終了する

    @system @REPO-WORKFLOW-CI-008-001
    Scenario: main のテストスイートが 1 つ失敗すると、main の実行が失敗する
      Given main の CI で、`pecot-actions:test-features-github` が失敗している
      And main の CI で、ほかのテストスイートがすべて成功している
      When GitHub が、テストスイートの結果の集計を開始する
      Then main の実行が失敗する
      And 失敗したテストスイートとして、`pecot-actions:test-features-github` が表示される

  @REPO-WORKFLOW-CI-009
  Rule: CI は、テストスイートか lint の入力が前回の成功した実行から変わっていない間、そのテストスイートか lint を実行せずに、前回の結果を使用する

    @system-integration @REPO-WORKFLOW-CI-009-001
    Scenario: 空の commit を push すると、すべてのテストスイートが前回の結果を使用する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And 開発者が、空の commit を push した
      When GitHub が、テストスイートの実行を開始する
      Then すべてのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @REPO-WORKFLOW-CI-009-002
    Scenario: 1 つのテストスイートのソースコードを変更すると、そのテストスイートだけを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And 開発者が、pecot-tools のテストスイートのソースコードの変更を push した
      When GitHub が、テストスイートの実行を開始する
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @REPO-WORKFLOW-CI-009-003
    Scenario: すべてのテストスイートの入力の環境変数を変更すると、すべてのテストスイートを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And すべてのテストスイートの入力の環境変数が、前回の実行から変わっている
      When GitHub が、テストスイートの実行を開始する
      Then すべてのテストスイートが実行される

    @system-integration @REPO-WORKFLOW-CI-009-004
    Scenario: aws コマンドのバージョンを変更すると、pecot-tools のテストスイートだけを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And aws コマンドのバージョンが、前回の実行から変わっている
      When GitHub が、テストスイートの実行を開始する
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @REPO-WORKFLOW-CI-009-005
    Scenario: aws コマンドをインストールすると、pecot-tools のテストスイートだけを実行する
      Given すべてのテストスイートが、aws コマンドの無い環境で成功している
      And その後に、aws コマンドが環境にインストールされた
      When GitHub が、テストスイートの実行を開始する
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @REPO-WORKFLOW-CI-009-006
    Scenario: 入力を変更せずに lint をもう一度実行すると、前回の結果を使用する
      Given lint が、前回の CI の実行で成功している
      When GitHub が、lint の実行を開始する
      Then lint が、実行されずに前回の結果を使用する

    @system-integration @REPO-WORKFLOW-CI-009-007
    Scenario: lint の対象のファイルを変更すると、lint をもう一度実行する
      Given lint が、前回の CI の実行で成功している
      And 開発者が、lint の対象のファイルの変更を push した
      When GitHub が、lint の実行を開始する
      Then lint が実行される
      And lint が成功する

    @system @REPO-WORKFLOW-CI-009-008
    Scenario: 入力を変更せずにテストスイートをもう一度実行すると、前回の結果を使用する
      Given テストスイートが、前回の CI の実行で成功している
      And テストスイートの入力が、前回の実行から変わっていない
      When GitHub が、テストスイートの実行を開始する
      Then すべてのテストスイートが、実行されずに前回の結果を使用する

  @REPO-WORKFLOW-CI-010
  Rule: 失敗した実行の結果は使用せず、入力を変更しなくても実行し直す

    @system-integration @REPO-WORKFLOW-CI-010-001
    Scenario: テストスイートが失敗した後に空の commit を push すると、そのテストスイートをもう一度実行する
      Given 1 つのテストスイートが、前回の CI の実行で失敗している
      And 開発者が、空の commit を push した
      When GitHub が、テストスイートの実行を開始する
      Then 前回失敗したテストスイートが実行される
      And テストスイートの実行が失敗する

    @system-integration @REPO-WORKFLOW-CI-010-002
    Scenario: lint が失敗した後に入力を変更せずに実行すると、lint をもう一度実行する
      Given lint が、前回の CI の実行で失敗している
      When GitHub が、lint の実行を開始する
      Then lint が実行される
      And lint が失敗する

  @REPO-WORKFLOW-CI-011
  Rule: PR で main に追加する変更は、CodeQL が Actions・JavaScript と TypeScript・Python のコードの解析を完了した変更だけにする
