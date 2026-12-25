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

  @req-ci-information-security-002
  Rule: 公開サイトには、このリポジトリの、公開サイトとテストレポートのワークフローの実行が作成した内容だけを公開する

    @system-integration
    Scenario: fork のリポジトリの実行が作成した内容は、保管しない
      Given `pages-build.yml` の実行の `head_repository` が、fork のリポジトリになっている
      When `pages-deploy.yml` が、その実行の完了を受け取る
        """
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C2",
         "head_repository": "fork/repo"}}
        """
      Then 「head_repository がこのリポではありません」と概要に表示される
      And 保管用のブランチの内容が変わらない

    @system-integration
    Scenario: 名前が同じで、ファイルが別のワークフローの実行が作成した内容は、保管しない
      Given 実行のワークフローの名前が、`pages-build` になっている
      And そのワークフローのファイルが、`pages-build.yml` と `test-report.yml` のどちらでもない
      When `pages-deploy.yml` が、その実行の完了を受け取る
        """
        {"workflow_run": {"name": "pages-build", "path": ".github/workflows/other.yml", "event": "push",
         "head_sha": "$C2"}}
        """
      Then 「workflow の path が」で始まる理由が、概要に表示される
      And 保管用のブランチの内容が変わらない
