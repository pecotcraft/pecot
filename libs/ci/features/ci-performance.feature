Feature: 性能

  @req-ci-performance-001
  Rule: CI は、テストスイートか lint の入力が前回の成功した実行から変わっていない間、そのテストスイートか lint を実行せずに、前回の結果を使用する

    @system-integration @scenario-ci-performance-001
    Scenario: 空の commit を push すると、すべてのテストスイートが前回の結果を使用する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And 開発者が、空の commit を push した
      When GitHub が、テストスイートの実行を開始する
      Then すべてのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @scenario-ci-performance-002
    Scenario: 1 つのテストスイートのソースコードを変更すると、そのテストスイートだけを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And 開発者が、pecot-tools のテストスイートのソースコードの変更を push した
      When GitHub が、テストスイートの実行を開始する
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @scenario-ci-performance-003
    Scenario: すべてのテストスイートの入力の環境変数を変更すると、すべてのテストスイートを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And すべてのテストスイートの入力の環境変数が、前回の実行から変わっている
      When GitHub が、テストスイートの実行を開始する
      Then すべてのテストスイートが実行される

    @system-integration @scenario-ci-performance-004
    Scenario: aws コマンドのバージョンを変更すると、pecot-tools のテストスイートだけを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And aws コマンドのバージョンが、前回の実行から変わっている
      When GitHub が、テストスイートの実行を開始する
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @scenario-ci-performance-005
    Scenario: aws コマンドをインストールすると、pecot-tools のテストスイートだけを実行する
      Given すべてのテストスイートが、aws コマンドの無い環境で成功している
      And その後に、aws コマンドが環境にインストールされた
      When GitHub が、テストスイートの実行を開始する
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートが、実行されずに前回の結果を使用する

    @system-integration @scenario-ci-performance-006
    Scenario: 入力を変更せずに lint をもう一度実行すると、前回の結果を使用する
      Given lint が、前回の CI の実行で成功している
      When GitHub が、lint の実行を開始する
      Then lint が、実行されずに前回の結果を使用する

    @system-integration @scenario-ci-performance-007
    Scenario: lint の対象のファイルを変更すると、lint をもう一度実行する
      Given lint が、前回の CI の実行で成功している
      And 開発者が、lint の対象のファイルの変更を push した
      When GitHub が、lint の実行を開始する
      Then lint が実行される
      And lint が成功する

    @system @scenario-ci-performance-008
    Scenario: 入力を変更せずにテストスイートをもう一度実行すると、前回の結果を使用する
      Given テストスイートが、前回の CI の実行で成功している
      And テストスイートの入力が、前回の実行から変わっていない
      When GitHub が、テストスイートの実行を開始する
      Then すべてのテストスイートが、実行されずに前回の結果を使用する

  @req-ci-performance-002
  Rule: 失敗した実行の結果は使用せず、入力を変更しなくても実行し直す

    @system-integration @scenario-ci-performance-009
    Scenario: テストスイートが失敗した後に空の commit を push すると、そのテストスイートをもう一度実行する
      Given 1 つのテストスイートが、前回の CI の実行で失敗している
      And 開発者が、空の commit を push した
      When GitHub が、テストスイートの実行を開始する
      Then 前回失敗したテストスイートが実行される
      And テストスイートの実行が失敗する

    @system-integration @scenario-ci-performance-010
    Scenario: lint が失敗した後に入力を変更せずに実行すると、lint をもう一度実行する
      Given lint が、前回の CI の実行で失敗している
      When GitHub が、lint の実行を開始する
      Then lint が実行される
      And lint が失敗する
