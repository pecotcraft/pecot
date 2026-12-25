Feature: 情報セキュリティ

  @req-ci-information-security-001
  Rule: MCP サーバの npm パッケージは、利用者に配布しない MCP サーバのソースコード・ソースマップ・証明書を含まない

    @system-integration
    Scenario: pecot-tools の npm パッケージの中身に、ソースコードとソースマップと証明書がない
      Given HEAD に pecot-tools のリリースのタグがない
      When `publish-npm.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run --skip-build
        """
      Then 中身の一覧に、`cli/src/` のファイルと、拡張子が `.map`・`.pem` のファイルがない
