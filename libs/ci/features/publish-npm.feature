Feature: publish-npm

  @req-publish-npm-001
  Rule: `publish-npm.yml` は、main の変更ごとに、変更されたプラグインの MCP サーバの開発版だけを公開し、正式版の dist-tag `latest` を変更しない

    @system-integration
    Scenario: main に pecot-tools の変更が push されると、pecot-tools の開発版だけを `next` で公開する
      Given pecot-tools のバージョンが、1.2.3 になっている
      And main に、pecot-tools のファイルだけを変更した commit が push された
      When GitHub が、main への push で `publish-npm.yml` を起動する
        """
        {"event_name": "push", "ref": "refs/heads/main", "run_number": 57}
        """
      Then `@pecot/tools-mcp` の `1.2.4-dev.57` が、dist-tag `next` で公開される
      And `@pecot/tools-mcp` の dist-tag `latest` が変わらない
      And `@pecot/visual-mcp` と `@pecot/workflow-mcp` は公開されない

    @system-integration
    Scenario: main に 3 つのプラグインに共通のファイルの変更が push されると、3 つの開発版を `next` で公開する
      Given main に、`pnpm-lock.yaml` だけを変更した commit が push された
      When GitHub が、main への push で `publish-npm.yml` を起動する
        """
        {"event_name": "push", "ref": "refs/heads/main", "run_number": 57}
        """
      Then `@pecot/visual-mcp`・`@pecot/tools-mcp`・`@pecot/workflow-mcp` の開発版が、dist-tag `next` で公開される

    @system-integration
    Scenario: 親の commit が無い checkout で開発版を作成すると、npm パッケージを作成して正常終了する
      Given `publish-npm.yml` の checkout が、main の最新の commit 1 件だけを取得している
      And pecot-tools の開発版の脆弱性の確認が正常終了している
      When `publish-npm.yml` が `bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run` を実行する
        """
        bash plugins/pecot-tools/cli/bin/publish-mcp-dist.sh --dry-run --skip-build
        """
      Then npm パッケージのファイル名と、中身のファイルの一覧が表示される

    @system
    Scenario: main 以外のブランチから開発版の公開を起動すると、公開せずに失敗する
      Given 開発者が、main 以外のブランチで作業している
      When 開発者が、`tag` と `dry-run` を指定せずに、そのブランチで `publish-npm.yml` を起動する
        """
        {"event_name": "workflow_dispatch", "ref": "refs/heads/feature", "run_number": 57, "inputs": {"tag": "", "dry-run": false}}
        """
      Then 失敗として終了し、開発版の公開は main からだけ起動できることが表示される
      And どの npm パッケージも公開されない

  @req-publish-npm-002
  Rule: `publish-npm.yml` は、以前の実行を再実行しても、開発版の dist-tag `next` を、以前のバージョンに変更しない

    @system
    Scenario: `next` が実行の番号 12 の開発版を指定しているときに、実行の番号 10 の実行を再実行すると、公開せずに正常終了する
      Given `@pecot/tools-mcp` の dist-tag `next` が、実行の番号 12 の開発版を指定している
      And 実行の番号 10 の開発版は、npm に公開されていない
      When 開発者が、実行の番号 10 の `publish-npm.yml` の実行を再実行する
        """
        {"event_name": "push", "ref": "refs/heads/main", "run_number": 10}
        """
      Then `next` が、より新しい開発版を指定していることが表示され、正常終了する
      And `@pecot/tools-mcp` の dist-tag `next` が変わらない
