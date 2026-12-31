Feature: テスト

  @req-ci-test-001
  Rule: CI は、もし変更が影響するテストスイートか lint が成功していないなら、必須のチェックを失敗にする

    @system
    Scenario: テストスイートが 1 つ失敗した PR は、必須のチェックが失敗する
      Given PR の CI で、lint の job がすべて成功している
      And テストスイート `pecot-workflow:test-mcp` の job が失敗している
      When `ci.yml` が、PR の job の結果をまとめる
        """
        bash libs/ci/bin/check-ci-result.sh
        """
      Then 必須のチェック `ci-result` が失敗する
      And `tests (pecot-workflow:test-mcp): failure` が表示される

    @system
    Scenario: 実行されなかったテストスイートがある PR は、必須のチェックが失敗する
      Given PR の変更の影響のあるテストスイートに、`pecot-tools:test-mcp` がある
      And `pecot-tools:test-mcp` の job が、PR の CI の job の一覧に無い
      When `ci.yml` が、PR の job の結果をまとめる
        """
        bash libs/ci/bin/check-ci-result.sh
        """
      Then 必須のチェック `ci-result` が失敗する
      And `tests (pecot-tools:test-mcp): missing` が表示される

  @req-ci-test-002
  Rule: CI は、開発者が使用する開発コンテナと同じ環境で、テストと lint を実行する

    @system-integration
    Scenario: 開発コンテナの定義を変更した PR は、変更後の定義のコンテナでテストを実行する
      Given PR が `.devcontainer/Dockerfile` を変更している
      And 変更後の定義のイメージが、レジストリに無い
      When `ci.yml` が、PR のテストスイートの job を開始する
        """
        bash libs/ci/bin/dev-container.sh up
        """
      Then PR の `.devcontainer/` から build したイメージ `pecot-ci-local` で、テストが実行される

  @req-ci-test-003
  Rule: 取り消された実行がテスト環境に残したリポジトリは、次の実行が削除する

    @system
    Scenario: 取り消された実行のリポジトリを削除し、実行中の実行のリポジトリは残す
      Given テスト環境に、取り消された実行のリポジトリがある
      And テスト環境に、実行中の実行のリポジトリがある
      When `system-integration.yml` が、テスト環境につなぐテストスイートの job を開始する
        """
        bash libs/ci/bin/sandbox-repo.sh sweep
        """
      Then 取り消された実行のリポジトリについて、`を削除した` と表示される
      And 実行中の実行のリポジトリは残る

  @req-ci-test-004
  Rule: 開発版のテストレポートは、CI が実行しなかったテストスイートも含めて、レポートの対象のすべてのテストスイートの結果を含む

    @system-integration
    Scenario: CI が実行しなかったテストスイートは、前の開発版の結果を含める
      Given main のコミットの CI が、テストスイート `pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果がある
      When `test-report.yml` が、main のシステム統合テストの実行の完了後に、開発版のテストレポートの材料を決定する
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve --head $HEAD --repo owner/repo --root $ROOT
        """
      Then `pecot-tools:test-mcp` の結果が、前の開発版から取得される
      And `pecot-tools:test-mcp` は、実行するテストスイートに含まれない

    @system-integration
    Scenario: 結果がどこにも無いテストスイートは、main のコミットで実行する
      Given main のコミットの CI が、テストスイート `pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果が無い
      When `test-report.yml` が、main のシステム統合テストの実行の完了後に、開発版のテストレポートの材料を決定する
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve --head $HEAD --repo owner/repo --root $ROOT
        """
      Then `pecot-tools:test-mcp` が、実行するテストスイートに含まれる

    @system-integration
    Scenario: `ci:test-features` を PR と main で分けて実行すると、両方のシナリオの結果を含める
      Given PR の CI が、`ci:test-features` のシステムテストのシナリオを実行している
      And main の実行が、`ci:test-features` のシステム統合テストのシナリオを実行している
      When `test-report.yml` が、main の実行が完了した後に、開発版のテストレポートの材料を収集する
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve --head $HEAD --repo owner/repo --root $ROOT
        """
      Then `ci:test-features` の結果に、システムテストのシナリオとシステム統合テストのシナリオの両方が含まれる

  @req-ci-test-005
  Rule: CI は、PR かマージキューで実行されると、変更が影響するテストスイートを、システム統合テストを除いて実行する

    @system
    Scenario: `libs/ci` を変更した PR で CI を実行すると、`ci:test-features` のシステムテストのシナリオだけを実行する
      Given PR が `libs/ci/bin/` のスクリプトを変更している
      And `ci:test-features` に、システムテストのシナリオと、システム統合テストのシナリオがある
      When `ci.yml` が、PR のテストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then システムテストのシナリオが実行される
      And システム統合テストのシナリオが実行されない

    @system
    Scenario: システム統合テストのシナリオだけを変更した PR で CI を実行すると、変更したシナリオを実行しない
      Given PR が、`pecot-workflow:test-features-github` のシステム統合テストのシナリオを 1 つだけ変更している
      When `ci.yml` が、PR のテストスイートの一覧を作成する
        """
        libs/ci/bin/list-test-lanes.sh $BASE $HEAD
        """
      Then `pecot-workflow:test-features-github` が一覧に含まれない

    @system
    Scenario: `libs/nx-release` を変更した PR をマージキューに追加すると、システム統合テストのシナリオだけの `nx-release:test-features` を実行しない
      Given マージキューに追加された PR が、`libs/nx-release/src/` を変更している
      And `nx-release:test-features` のシナリオが、すべてシステム統合テストになっている
      When `ci.yml` が、マージキューのテストスイートの一覧を作成する
        """
        libs/ci/bin/list-test-lanes.sh $BASE $HEAD
        """
      Then `nx-release:test-features` が一覧に含まれない
      And `nx-release:test-lib` が一覧に含まれる

  @req-ci-test-006
  Rule: CI は、main に commit が追加されると、変更が影響するシステム統合テストを実行する

    @system
    Scenario: `libs/ci` を変更した commit が main に追加されると、`ci:test-features` のシステム統合テストのシナリオだけを実行する
      Given main に追加された commit が、`libs/ci/bin/` のスクリプトを変更している
      And `ci:test-features` に、システムテストのシナリオと、システム統合テストのシナリオがある
      When `system-integration.yml` が、main のテストスイートを実行する
        """
        libs/ci/bin/run-affected-tests.sh
        """
      Then システム統合テストのシナリオが実行される
      And システムテストのシナリオが実行されない

    @system
    Scenario: 前回の実行が失敗していると、前回の変更が影響するテストスイートも実行する
      Given `libs/ci/bin/` を変更した commit の、システム統合テストの実行が失敗している
      And その後、main に追加された commit が、`plugins/pecot-tools/cli/src/` だけを変更している
      When `system-integration.yml` が、main のテストスイートの一覧を作成する
        """
        libs/ci/bin/list-test-lanes.sh $BASE $HEAD
        """
      Then `ci:test-features` と `pecot-tools:test-features-aws` が一覧に含まれる

  @req-ci-test-007
  Rule: CI は、もし main のシステム統合テストが失敗したなら、main の実行を失敗として終了する

    @system
    Scenario: `pecot-actions:test-features-github` のシナリオが 1 つ失敗すると、main の実行が失敗する
      Given main の実行で、`pecot-actions:test-features-github` の job が失敗している
      And ほかのテストスイートの job が、すべて成功している
      When `system-integration.yml` が、job の結果をまとめる
        """
        bash libs/ci/bin/check-ci-result.sh
        """
      Then main の実行が失敗する
      And `tests (pecot-actions:test-features-github): failure` が表示される
