Feature: 性能

  @req-ci-performance-001
  Rule: CI は、テストスイートか lint の入力が前回の成功した実行から変わっていない間、そのテストスイートか lint を実行せずに、前回の結果を使用する

    @system-integration
    Scenario: 空の commit を追加して push し直すと、すべてのテストスイートが前回の結果を使用する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And 開発者が、空の commit を 1 件追加して push している
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then すべてのテストスイートが、実行されずに前回の結果を使用する

    @system-integration
    Scenario: 1 つのテストスイートのソースを変更すると、そのテストスイートだけを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And 開発者が、pecot-tools のテストスイートのソースを変更して push している
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then pecot-tools のテストスイートだけが実行され、ほかのテストスイートは前回の結果を使用する

    @system-integration
    Scenario: すべてのテストスイートの入力に宣言した環境変数を変更すると、すべてのテストスイートを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And すべてのテストスイートの入力に宣言した環境変数の値が、前回の実行から変わっている
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then すべてのテストスイートが実行される

    @system-integration
    Scenario: aws コマンドのバージョンを変更すると、そのバージョンを入力に宣言したテストスイートだけを実行する
      Given すべてのテストスイートが、前回の CI の実行で成功している
      And `aws --version` の出力のバージョンが、前回の実行から変わっている
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then pecot-tools のテストスイートだけが実行され、ほかのテストスイートは前回の結果を使用する

    @system-integration
    Scenario: aws コマンドをインストールすると、aws コマンドのバージョンを入力に宣言した pecot-tools のテストスイートだけを実行する
      Given すべてのテストスイートが、aws コマンドの無い環境で成功している
      And その後、環境に aws コマンドがインストールされている
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then pecot-tools のテストスイートだけが実行される
      And ほかのテストスイートは、前回の結果を使用する

    @system-integration
    Scenario: 入力を変更せずに lint をもう一度実行すると、前回の結果を使用する
      Given lint が、前回の CI の実行で成功している
      When CI が、入力を変更せずに lint をもう一度実行する
        """
        libs/ci/bin/run-affected-lint.sh lane-lint/src.txt
        """
      Then lint が、実行されずに前回の結果を使用する

    @system-integration
    Scenario: lint の入力を変更すると、lint をもう一度実行する
      Given lint が、前回の CI の実行で成功している
      And 開発者が、lint の対象のファイルを変更して push している
      When CI が、lint を実行する
        """
        libs/ci/bin/run-affected-lint.sh lane-lint/src.txt
        """
      Then lint が実行される

    @system
    Scenario: 入力を変更していないテストスイートを実行すると、前回の結果を使用する
      Given テストスイートが、前回の CI の実行で成功している
      And テストスイートの入力が、前回の実行から変わっていない
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then テストスイートが、実行されずに前回の結果を使用する

  @req-ci-performance-002
  Rule: 失敗した実行の結果は使用せず、入力を変更しなくても実行し直す

    @system-integration
    Scenario: 失敗したテストスイートは、空の commit を追加して push し直しても、実行し直す
      Given あるテストスイートが、前回の CI の実行で失敗している
      And 開発者が、空の commit を 1 件追加して push している
      When CI が、テストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then そのテストスイートが実行され、0 以外の終了コードで終了する

    @system-integration
    Scenario: 失敗した lint は、入力を変更しなくても、実行し直す
      Given lint が、前回の CI の実行で失敗している
      When CI が、入力を変更せずに lint をもう一度実行する
        """
        libs/ci/bin/run-affected-lint.sh lane-lint/src.txt
        """
      Then lint が実行され、0 以外の終了コードで終了する
