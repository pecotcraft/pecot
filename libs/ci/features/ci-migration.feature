Feature: 移行

  @req-ci-migration-001
  Rule: リリースの処理は、リリースしたバージョンの MCP サーバだけを、npm に公開する

    @system-integration
    Scenario: HEAD にリリースのタグがあるプラグインの npm パッケージを、Release に添付する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` と、そのタグの Release がある
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then Release に `pecot-tools-mcp-1.2.3.tgz` が添付される
      And タグ `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される

    @system-integration
    Scenario: HEAD にリリースのタグがないプラグインの npm パッケージは、作成しない
      Given pecot-tools の版が 1.2.3 で、HEAD にタグ `pecot-tools-v1.2.3` がない
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 0 になる
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system-integration
    Scenario: タグの Release を確認できないと、npm パッケージを添付せずに失敗する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` があり、そのタグの Release がない
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 1 になり、`gh release view` のエラーの出力が表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

    @system-integration
    Scenario: `--dry-run` を指定すると、npm パッケージの中身と gh のコマンドを表示する
      Given HEAD に pecot-tools のリリースのタグがない
      When `publish-npm.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run --skip-build
        """
      Then npm パッケージのファイル名と、中身のファイルの一覧が表示される
      And `gh release upload` と `gh workflow run publish-npm.yml` のコマンドが表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

  @req-ci-migration-002
  Rule: リリースの処理は、git にコミットしていない変更を含む npm パッケージを公開しない

    @system-integration
    Scenario: プラグインのファイルにコミットしていない変更があると、失敗する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` がある
      And `plugins/pecot-tools` に、コミットしていない変更がある
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 1 になり、変更したファイルのパスが表示される
      And Release に npm パッケージが添付されず、`publish-npm.yml` も起動されない

  @req-ci-migration-003
  Rule: リリースの処理は、途中で失敗しても、同じバージョンで再実行できる

    @system-integration
    Scenario: npm パッケージを添付した Release に、もう一度添付する
      Given pecot-tools の版が、1.2.3 になっている
      And HEAD に、タグ `pecot-tools-v1.2.3` がある
      And そのタグの Release に、`pecot-tools-mcp-1.2.3.tgz` が添付されている
      When `release.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --skip-build
        """
      Then 終了コードが 0 になり、Release の `pecot-tools-mcp-1.2.3.tgz` が置き換えられる
      And タグ `pecot-tools-v1.2.3` を指定して、`publish-npm.yml` が起動される
