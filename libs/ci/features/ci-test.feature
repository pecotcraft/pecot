Feature: テスト

  @req-ci-test-001
  Rule: PR で main に追加する変更は、影響のあるテストスイートと lint がすべて成功した変更だけにする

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
      When `ci.yml` が、テスト環境につなぐテストスイートの job を開始する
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
      When `test-report.yml` が、main への push で開発版のテストレポートの材料を決定する
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve --head $HEAD --repo owner/repo --root $ROOT
        """
      Then `pecot-tools:test-mcp` の結果が、前の開発版から取得される
      And `pecot-tools:test-mcp` は、実行するテストスイートに含まれない

    @system-integration
    Scenario: 結果がどこにも無いテストスイートは、main のコミットで実行する
      Given main のコミットの CI が、テストスイート `pecot-tools:test-mcp` を実行していない
      And 前の開発版のテストレポートに、`pecot-tools:test-mcp` の結果が無い
      When `test-report.yml` が、main への push で開発版のテストレポートの材料を決定する
        """
        python3 libs/ci/src/test_report/dev_sources.py resolve --head $HEAD --repo owner/repo --root $ROOT
        """
      Then `pecot-tools:test-mcp` が、実行するテストスイートに含まれる
