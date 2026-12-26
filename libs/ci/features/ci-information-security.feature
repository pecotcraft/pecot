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
        {"workflow_run": {"path": ".github/workflows/pages-build.yml", "event": "push", "head_sha": "$C2"}}
        """
      Then 「head_repository がこのリポではありません」と概要に表示される
      And 保管用のブランチの内容が変わらない

    @system-integration
    Scenario: 名前が同じで、ファイルが別のワークフローの実行が作成した内容は、保管しない
      Given 実行のワークフローの名前が、`pages-build` になっている
      And そのワークフローのファイルが、`pages-build.yml` と `test-report.yml` のどちらでもない
      When `pages-deploy.yml` が、その実行の完了を受け取る
        """
        {"workflow_run": {"event": "push", "head_sha": "$C2"}}
        """
      Then 「workflow の path が」で始まる理由が、概要に表示される
      And 保管用のブランチの内容が変わらない

  @req-ci-information-security-003
  Rule: ボードを同期する Lambda は、署名が webhook の secret と一致しない要求では、ワークフローを起動しない

    @system
    Scenario: ほかの App の secret で署名した要求では、ワークフローを起動しない
      Given 要求の署名が、security-alerts の App の secret で作成されている
      When その要求が、`/dependabot-prs` に送信される
        """
        POST /dependabot-prs
        X-GitHub-Event: pull_request
        """
      Then ワークフローは起動されない
      And Lambda が、状態コード 401 と `invalid signature` を返す

  @req-ci-information-security-004
  Rule: ボードを同期する Lambda は、token・エラーメッセージ・webhook の本文を、ログに出力しない。本文のうち、`action` と alert の番号だけは出力する

    @system
    Scenario: ワークフローの起動に失敗しても、token とエラーメッセージをログに出力しない
      Given GitHub が、ワークフローの起動の要求に状態コード 500 を返す
      When GitHub が、このリポジトリの `dependabot_alert` のイベントを `/security-alerts` に送信する
        """
        POST /security-alerts
        X-GitHub-Event: dependabot_alert
        """
      Then ログに、失敗した段階 `dispatch` と状態コード 500 が出力される
      And ログに、token とエラーメッセージが出力されない

  @req-ci-information-security-005
  Rule: PR で main に追加する変更は、CodeQL が Actions・JavaScript と TypeScript・Python のコードの解析を完了した変更だけにする

  @req-ci-information-security-006
  Rule: 開発コンテナのイメージの build は、checksum が一致しない actionlint を配置せずに、失敗する

    @system
    Scenario: 取得した actionlint の checksum が一致しないと、build が失敗する
      Given 取得した actionlint のファイルの checksum が、定義の値と異なる
      When 開発者が、開発コンテナのイメージを build する
        """
        bash .devcontainer/features/actionlint/install.sh
        """
      Then build が失敗する
      And actionlint は、イメージに配置されない
